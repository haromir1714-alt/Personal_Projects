import json
import logging
import secrets
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from services.config import ROOT, configuration
from services.errors import AppError
from services.ollama import Ollama
from services.pdf_reader import MAX_FILE_BYTES, extract_pdf
from services.summarizer import Jobs


class Application:
    def __init__(self, config, ai=None, extractor=extract_pdf):
        self.config = config
        self.ai = ai or Ollama(config)
        self.extractor = extractor
        self.jobs = Jobs(self.ai)
        self.documents = {}
        self.lock = threading.RLock()
        self.extracting = False

    def document(self, document_id):
        with self.lock:
            stored = self.documents.get(document_id)
            current = self.jobs.current()
            active = current and current["status"] == "running" and current["documentId"] == document_id
            if stored is None or not active and time.monotonic() - stored["created"] > 1800:
                self.documents.pop(document_id, None)
                raise AppError("DOCUMENT_EXPIRED", "문서가 없거나 30분 보관 시간이 지났습니다. PDF를 다시 올려 주세요.", 404)
            return stored["document"]

    def route(self, method, path, headers, body=b"", port=None):
        def response(status, value):
            return status, "application/json; charset=utf-8", json.dumps(value, ensure_ascii=False).encode("utf-8")
        port = self.config.port if port is None else port
        try:
            if headers.get("host") not in {f"127.0.0.1:{port}", f"localhost:{port}"}:
                raise AppError("HOST", "허용하지 않는 호스트입니다.", 403)
            pathname = urlsplit(path).path
            assets = {"/": ("index.html", "text/html"), "/index.html": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"),
                      "/styles.css": ("styles.css", "text/css"), "/icon.svg": ("icon.svg", "image/svg+xml")}
            if not pathname.startswith("/api/"):
                if method not in {"GET", "HEAD"}:
                    raise AppError("METHOD", "지원하지 않는 요청 방식입니다.", 405)
                if pathname not in assets:
                    raise AppError("NOT_FOUND", "파일을 찾지 못했습니다.", 404)
                name, mime = assets[pathname]
                return 200, mime + "; charset=utf-8", b"" if method == "HEAD" else (ROOT / "public" / name).read_bytes()
            if method == "GET":
                if pathname == "/api/status":
                    return response(200, self.ai.status())
                if pathname == "/api/current":
                    return response(200, {"job": self.jobs.current()})
                if pathname.startswith("/api/documents/"):
                    document_id = pathname.removeprefix("/api/documents/")
                    return response(200, {"id": document_id, **self.document(document_id)})
                if pathname.startswith("/api/jobs/"):
                    job = self.jobs.get(pathname.removeprefix("/api/jobs/"))
                    with self.lock:
                        if job["documentId"] in self.documents:
                            self.documents[job["documentId"]]["created"] = time.monotonic()
                    return response(200, job)
                raise AppError("NOT_FOUND", "API를 찾지 못했습니다.", 404)
            if method != "POST":
                raise AppError("METHOD", "지원하지 않는 요청 방식입니다.", 405)
            if headers.get("origin") != "http://" + headers["host"] or headers.get("x-pdf-client") != "1":
                raise AppError("ORIGIN", "앱 화면에서 요청해 주세요.", 403)
            mime = headers.get("content-type", "").split(";")[0].strip()
            if pathname == "/api/extract":
                if mime != "application/pdf":
                    raise AppError("FILE_TYPE", "PDF 파일만 지원합니다.")
                with self.lock:
                    if self.extracting or self.jobs.busy():
                        raise AppError("BUSY", "다른 문서 작업이 진행 중입니다.", 409)
                    self.extracting = True
                try:
                    document = self.extractor(body)
                    with self.lock:
                        now = time.monotonic()
                        self.documents = {key: value for key, value in self.documents.items() if now - value["created"] <= 1800}
                        while len(self.documents) >= 3:
                            old = next(iter(self.documents))
                            self.jobs.clear_document(old)
                            del self.documents[old]
                        document_id = secrets.token_urlsafe(24)
                        self.documents[document_id] = {"created": now, "document": document}
                    return response(200, {"id": document_id, **document})
                finally:
                    with self.lock:
                        self.extracting = False
            if mime != "application/json" or len(body) > 8192:
                raise AppError("BODY", "요청 형식이나 크기를 확인해 주세요.")
            try:
                value = json.loads(body)
                if not isinstance(value, dict):
                    raise ValueError("object")
            except (ValueError, UnicodeError):
                raise AppError("JSON", "요청 JSON이 올바르지 않습니다.") from None
            if pathname == "/api/summarize":
                document_id = value.get("documentId")
                if not isinstance(document_id, str):
                    raise AppError("DOCUMENT", "문서를 먼저 올려 주세요.")
                with self.lock:
                    if self.extracting:
                        raise AppError("BUSY", "문서 추출이 진행 중입니다.", 409)
                    result = self.jobs.start(document_id, self.document(document_id), value.get("startPage"), value.get("endPage"), value.get("mode"))
                return response(202, result)
            if pathname == "/api/cancel":
                return response(200, self.jobs.cancel(str(value.get("jobId", ""))))
            if pathname == "/api/clear":
                document_id = value.get("documentId")
                if not isinstance(document_id, str):
                    raise AppError("DOCUMENT", "문서 식별자를 확인해 주세요.")
                with self.lock:
                    self.jobs.clear_document(document_id)
                    self.documents.pop(document_id, None)
                return response(200, {"ok": True})
            raise AppError("NOT_FOUND", "API를 찾지 못했습니다.", 404)
        except AppError as error:
            return response(error.status, {"code": error.code, "error": str(error)})
        except Exception:
            return response(500, {"code": "INTERNAL_ERROR", "error": "처리하지 못했습니다. 기존 결과를 유지하고 다시 시도해 주세요."})


def create_server(application, port=None):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def handle_request(self):
            self.close_connection = True
            self.connection.settimeout(15)
            headers = {key.lower(): value for key, value in self.headers.items()}
            maximum = MAX_FILE_BYTES if urlsplit(self.path).path == "/api/extract" else 8192
            body = b""
            try:
                size = int(headers.get("content-length", "0"))
                if size < 0 or size > maximum or "transfer-encoding" in headers:
                    raise AppError("BODY_SIZE", "요청 크기나 전송 형식이 올바르지 않습니다.", 413)
                if self.command == "POST":
                    body = self.rfile.read(size)
                    if len(body) != size:
                        raise AppError("BODY_SIZE", "요청 본문을 끝까지 받지 못했습니다.")
                status, mime, content = application.route(self.command, self.path, headers, body, self.server.server_port)
            except AppError as error:
                status, mime, content = error.status, "application/json; charset=utf-8", json.dumps({"error": str(error), "code": error.code}, ensure_ascii=False).encode("utf-8")
            except (OSError, ValueError):
                status, mime, content = 400, "application/json; charset=utf-8", b'{"error":"Invalid request body"}'
            self.send_response(status)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(content)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
            self.end_headers()
            if self.command != "HEAD":
                try:
                    self.wfile.write(content)
                except OSError:
                    pass

        do_GET = handle_request
        do_HEAD = handle_request
        do_POST = handle_request
        do_DELETE = handle_request
        do_PUT = handle_request

    return ThreadingHTTPServer(("127.0.0.1", application.config.port if port is None else port), Handler)


def main():
    logging.disable(logging.CRITICAL)
    try:
        config = configuration(env_file=ROOT / ".env")
        server = create_server(Application(config))
    except Exception:
        print("실행하지 못했습니다. 포트 사용 여부와 .env 설정을 확인해 주세요.")
        return 1
    print(f"PDF Summary: http://127.0.0.1:{config.port}\n종료: Ctrl+C")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

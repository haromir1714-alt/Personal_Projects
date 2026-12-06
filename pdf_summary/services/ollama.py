import json
import socket
from urllib.error import HTTPError, URLError
from urllib.request import Request, ProxyHandler, HTTPRedirectHandler, build_opener

from .errors import AppError


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def transport(url, payload, timeout):
    body = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = Request(url, data=body, headers={"Content-Type": "application/json"}, method="GET" if body is None else "POST")
    try:
        with build_opener(ProxyHandler({}), NoRedirect()).open(request, timeout=timeout) as response:
            if int(response.headers.get("Content-Length", "0")) > 1024 * 1024:
                raise AppError("LARGE_RESPONSE", "모델 응답이 너무 큽니다.", 502)
            content = response.read(1024 * 1024 + 1)
            if len(content) > 1024 * 1024:
                raise AppError("LARGE_RESPONSE", "모델 응답이 너무 큽니다.", 502)
            value = json.loads(content)
            if not isinstance(value, dict):
                raise ValueError("response object")
            return value
    except AppError:
        raise
    except HTTPError as error:
        raise AppError("MODEL_MISSING" if error.code == 404 else "MODEL_ERROR", "Ollama 모델 또는 요청 상태를 확인해 주세요.", 503) from None
    except (TimeoutError, socket.timeout):
        raise AppError("MODEL_TIMEOUT", "로컬 모델 응답 시간이 초과되었습니다. 더 짧은 범위로 다시 시도해 주세요.", 504) from None
    except URLError as error:
        if isinstance(error.reason, (TimeoutError, socket.timeout)):
            raise AppError("MODEL_TIMEOUT", "로컬 모델 응답 시간이 초과되었습니다.", 504) from None
        raise AppError("CONNECTION_FAILED", "Ollama에 연결하지 못했습니다. 실행 상태와 모델 목록을 확인해 주세요.", 503) from None
    except (ValueError, UnicodeError):
        raise AppError("INVALID_RESPONSE", "Ollama 응답 형식이 올바르지 않습니다.", 502) from None


class Ollama:
    def __init__(self, config, request=transport):
        self.config = config
        self.request = request

    def _call(self, endpoint, body=None, timeout=None):
        return self.request(self.config.base_url + endpoint, body, timeout or self.config.timeout)

    def verify(self):
        data = self._call("/api/tags", timeout=5)
        if not isinstance(data.get("models"), list):
            raise AppError("INVALID_RESPONSE", "Ollama 모델 목록 형식이 올바르지 않습니다.", 502)

        def canonical(name):
            return (name if ":" in name else name + ":latest") if isinstance(name, str) else ""

        model = next((item for item in data["models"] if isinstance(item, dict) and canonical(item.get("name", item.get("model"))) == canonical(self.config.model)), None)
        if model is None:
            raise AppError("MODEL_MISSING", "설정한 모델이 없습니다. README의 모델 다운로드 방법을 확인해 주세요.", 503)
        if model.get("remote_host") or model.get("remote_model"):
            raise AppError("REMOTE_BLOCKED", "클라우드·원격 모델은 사용하지 않습니다.", 503)
        detail = self._call("/api/show", {"model": self.config.model}, timeout=5)
        if detail.get("remote_host") or detail.get("remote_model"):
            raise AppError("REMOTE_BLOCKED", "원격 모델 별칭을 사용할 수 없습니다.", 503)
        capabilities = detail.get("capabilities")
        if not isinstance(capabilities, list) or "completion" not in capabilities or detail.get("details", {}).get("format") != "gguf":
            raise AppError("UNSUPPORTED_MODEL", "로컬 텍스트 생성 GGUF 모델이 필요합니다.", 503)
        return detail

    def status(self):
        try:
            self.verify()
            return {"ready": True, "model": self.config.model, "message": "로컬 요약 모델 준비 완료"}
        except AppError as error:
            return {"ready": False, "model": self.config.model, "message": str(error), "code": error.code}
        except Exception:
            return {"ready": False, "model": self.config.model, "message": "모델 상태를 확인하지 못했습니다."}

    def generate(self, system, payload, schema, *, detail, cancelled):
        if cancelled.is_set():
            raise AppError("CANCELLED", "요약을 취소했습니다.", 409)
        body = {"model": self.config.model, "messages": [{"role": "system", "content": system}, {"role": "user", "content": json.dumps(payload, ensure_ascii=False)}],
                "stream": False, "format": schema, "options": {"temperature": 0.1, "num_ctx": 12288, "num_predict": 1536}, "keep_alive": "5m"}
        if False in detail.get("thinking", {}).get("values", []):
            body["think"] = False
        data = self._call("/api/chat", body)
        if cancelled.is_set():
            raise AppError("CANCELLED", "요약을 취소했습니다.", 409)
        if data.get("remote_host") or data.get("remote_model"):
            raise AppError("REMOTE_BLOCKED", "원격 모델 응답은 사용하지 않습니다.", 502)
        if data.get("done") is not True or data.get("done_reason") == "length" or data.get("message", {}).get("role") != "assistant":
            raise AppError("INCOMPLETE_RESPONSE", "모델 응답이 끝까지 생성되지 않았습니다. 범위를 줄여 다시 시도해 주세요.", 502)
        try:
            value = json.loads(data["message"]["content"])
            if not isinstance(value, dict):
                raise ValueError("object required")
            return value
        except (KeyError, TypeError, ValueError):
            raise AppError("INVALID_RESULT", "모델의 요약 JSON 형식이 올바르지 않습니다.", 502) from None

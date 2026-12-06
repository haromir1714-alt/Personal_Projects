import json
import re
import time
import unittest

from app import Application
from services.config import Config, ROOT
from services.pdf_reader import extract_bytes
from tests.fixtures import make_pdf, FakeAI


class ServerTests(unittest.TestCase):
    def setUp(self):
        self.app = Application(Config(), ai=FakeAI(), extractor=extract_bytes)
        self.headers = {"host": "127.0.0.1:5186", "origin": "http://127.0.0.1:5186", "x-pdf-client": "1", "content-type": "application/json"}

    def request(self, path, value=None, method=None, **changes):
        headers = {**self.headers, **changes}
        body = value if isinstance(value, bytes) else b"" if value is None else json.dumps(value).encode()
        status, mime, body = self.app.route(method or ("GET" if value is None else "POST"), path, headers, body)
        return status, json.loads(body) if mime.startswith("application/json") else body

    def upload(self):
        status, value = self.request("/api/extract", make_pdf(), **{"content-type": "application/pdf"})
        self.assertEqual(status, 200)
        return value

    def test_static_allowlist(self):
        for path in ("/", "/index.html", "/styles.css", "/app.js", "/icon.svg"):
            self.assertEqual(self.request(path)[0], 200)
        for path in ("/.env", "/README.md", "/services/pdf_reader.py", "/../empathy_diary/app.js", "/%2e%2e/README.md"):
            self.assertEqual(self.request(path)[0], 404)
        self.assertEqual(self.request("/", method="HEAD")[1], b"")

    def test_host_origin_marker_and_mime(self):
        self.assertEqual(self.request("/", host="evil.example")[0], 403)
        for changes in ({"origin": "http://evil.example"}, {"x-pdf-client": ""}, {"content-type": "text/plain"}):
            self.assertEqual(self.request("/api/summarize", {}, **changes)[0], 403 if "content-type" not in changes else 400)
        self.assertEqual(self.request("/api/extract", make_pdf())[0], 400)

    def test_upload_and_both_summary_modes(self):
        document = self.upload()
        for mode in ("normal", "brief"):
            status, job = self.request("/api/summarize", {"documentId": document["id"], "startPage": 1, "endPage": 2, "mode": mode})
            self.assertEqual(status, 202)
            deadline = time.monotonic() + 3
            while self.app.jobs.busy() and time.monotonic() < deadline:
                time.sleep(0.005)
            status, result = self.request("/api/jobs/" + job["id"])
            self.assertEqual(status, 200)
            self.assertEqual(result["status"], "completed")
            self.assertEqual(result["result"]["mode"], mode)

    def test_invalid_document_range_json_and_method(self):
        self.assertEqual(self.request("/api/summarize", {"documentId": "missing", "startPage": 1, "endPage": 2, "mode": "normal"})[0], 404)
        self.assertEqual(self.request("/api/summarize", b"{bad")[0], 400)
        self.assertEqual(self.request("/api/status", method="DELETE")[0], 405)
        document = self.upload()
        self.assertEqual(self.request("/api/summarize", {"documentId": document["id"], "startPage": 2, "endPage": 1, "mode": "normal"})[0], 400)

    def test_expiration_and_clear(self):
        document = self.upload()
        self.assertEqual(self.request("/api/documents/" + document["id"])[1]["totalPages"], 2)
        self.app.documents[document["id"]]["created"] -= 1801
        self.assertEqual(self.request("/api/summarize", {"documentId": document["id"], "startPage": 1, "endPage": 2, "mode": "normal"})[0], 404)
        document = self.upload()
        self.assertEqual(self.request("/api/clear", {"documentId": document["id"]})[0], 200)
        self.assertNotIn(document["id"], self.app.documents)
        self.assertEqual(self.request("/api/documents/" + document["id"])[0], 404)

    def test_document_capacity_and_no_disk_file(self):
        for _ in range(4):
            self.upload()
        self.assertEqual(len(self.app.documents), 3)
        self.assertFalse((ROOT / "uploads").exists())

    def test_error_does_not_echo_raw_document(self):
        def fail(data):
            raise RuntimeError("private PDF content")
        self.app.extractor = fail
        status, value = self.request("/api/extract", make_pdf(), **{"content-type": "application/pdf"})
        self.assertEqual(status, 500)
        self.assertNotIn("private", json.dumps(value))

    def test_static_ids_and_app_references(self):
        html = (ROOT / "public" / "index.html").read_text(encoding="utf-8")
        app = (ROOT / "public" / "app.js").read_text(encoding="utf-8")
        ids = re.findall(r'\bid="([^"]+)"', html)
        self.assertEqual(len(ids), len(set(ids)))
        for target in re.findall(r'(?:href="#|for=")([^"]+)"', html):
            self.assertIn(target, ids)
        for target in re.findall(r"\$\('([^']+)'\)", app):
            self.assertIn(target, ids)


if __name__ == "__main__":
    unittest.main()

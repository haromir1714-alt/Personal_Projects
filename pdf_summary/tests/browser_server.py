import base64
import time

from app import Application, create_server
from services.config import Config
from services.errors import AppError
from tests.fixtures import FakeAI, make_pdf


class BrowserAI(FakeAI):
    def generate(self, *args, **kwargs):
        time.sleep(0.2)
        if kwargs["cancelled"].is_set():
            raise AppError("CANCELLED", "취소됨")
        return super().generate(*args, **kwargs)


if __name__ == "__main__":
    server = create_server(Application(Config(), ai=BrowserAI()), port=0)
    print("PORT=" + str(server.server_port), flush=True)
    print("PDF_BASE64=" + base64.b64encode(make_pdf()).decode("ascii"), flush=True)
    try:
        server.serve_forever()
    finally:
        server.server_close()

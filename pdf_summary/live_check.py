import threading
from services.config import ROOT, configuration
from services.errors import AppError
from services.ollama import Ollama
from services.pdf_reader import extract_pdf
from services.summarizer import summarize
from tests.fixtures import make_pdf


def main():
    try:
        document = extract_pdf(make_pdf())
        print("PDF_EXTRACTION_OK pages=" + str(document["totalPages"]))
        ai = Ollama(configuration(env_file=ROOT / ".env"))
        status = ai.status()
        if not status["ready"]:
            raise AppError("MODEL", status["message"])
        print("LOCAL_MODEL_READY " + status["model"])
        for mode in ("normal", "brief"):
            result = summarize(document, 1, 2, mode, ai, threading.Event(), lambda done, total, stage: print(f"PROGRESS {mode} {done}/{total}"))
            print(f"LIVE_SUMMARY_OK mode={mode} highlights={len(result['highlights'])}")
        return 0
    except AppError as error:
        print("LIVE_CHECK_FAILED " + str(error))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

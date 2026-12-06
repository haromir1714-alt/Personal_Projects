import json
import logging
import sys

from .errors import AppError
from .pdf_reader import extract_bytes, MAX_FILE_BYTES


def main():
    logging.disable(logging.CRITICAL)
    try:
        result = extract_bytes(sys.stdin.buffer.read(MAX_FILE_BYTES + 1))
    except AppError as error:
        result = {"code": error.code, "error": str(error)}
    except Exception:
        result = {"code": "EXTRACTION_FAILED", "error": "PDF를 처리하지 못했습니다."}
    sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False).encode("utf-8"))


if __name__ == "__main__":
    main()

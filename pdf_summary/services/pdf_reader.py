import io
import json
import os
import subprocess
import sys
import unicodedata

from .config import ROOT
from .errors import AppError

MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_PAGES = 100
MAX_TEXT_CHARS = 200_000
MAX_PAGE_CHARS = 30_000


def extract_bytes(data):
    """Extract in-process; production calls this inside a short-lived worker."""
    from pypdf import Configuration, apply_configuration

    limit = 5 * 1024 * 1024
    limits = Configuration(zlib_maximum_output_length=limit, lzw_maximum_output_length=limit,
                           run_length_maximum_output_length=limit, array_based_stream_maximum_output_length=limit,
                           maximum_declared_stream_length=limit, jbig2dec_binary=None)
    with apply_configuration(limits):
        return _extract_limited(data)


def _extract_limited(data):
    from pypdf import PdfReader

    if not isinstance(data, bytes) or not data or len(data) > MAX_FILE_BYTES:
        raise AppError("FILE_SIZE", "PDF는 10MB 이하만 지원합니다.")
    if not data.startswith(b"%PDF-"):
        raise AppError("INVALID_PDF", "PDF 파일 형식을 확인해 주세요.")
    try:
        reader = PdfReader(io.BytesIO(data), strict=True)
        if reader.is_encrypted:
            raise AppError("ENCRYPTED", "암호화된 PDF는 지원하지 않습니다. 잠금을 해제한 사본을 사용해 주세요.")
        count = len(reader.pages)
        if not 1 <= count <= MAX_PAGES:
            raise AppError("PAGE_LIMIT", "1~100쪽 PDF만 지원합니다. 문서를 나누어 주세요.")
        pages, total = [], 0
        for number, page in enumerate(reader.pages, 1):
            content = page.get_contents()
            if content is not None and len(content.get_data()) > 5 * 1024 * 1024:
                raise AppError("CONTENT_LIMIT", "페이지의 압축 해제 크기가 너무 큽니다. 문서를 나누어 주세요.")
            value = unicodedata.normalize("NFC", page.extract_text() or "")
            value = "".join(ch for ch in value if ch in "\n\t" or ord(ch) >= 32 and ord(ch) != 127).strip()
            total += len(value)
            if len(value) > MAX_PAGE_CHARS or total > MAX_TEXT_CHARS:
                raise AppError("TEXT_LIMIT", "추출 텍스트가 너무 많습니다. PDF를 나누어 주세요. 일부만 잘라 처리하지 않습니다.")
            pages.append({"number": number, "text": value})
        if not total:
            raise AppError("NO_TEXT", "읽을 수 있는 텍스트가 없습니다. 빈 문서나 스캔 PDF일 수 있으며 OCR은 포함하지 않습니다.")
        empty = [item["number"] for item in pages if not item["text"]]
        return {"pages": pages, "totalPages": count, "characters": total, "emptyPages": empty}
    except AppError:
        raise
    except Exception:
        raise AppError("INVALID_PDF", "PDF를 읽지 못했습니다. 손상·지원하지 않는 구조·과도한 압축 여부를 확인해 주세요.") from None


def extract_pdf(data, timeout=25):
    if not isinstance(data, bytes) or not data or len(data) > MAX_FILE_BYTES:
        raise AppError("FILE_SIZE", "PDF는 10MB 이하만 지원합니다.")
    flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    try:
        result = subprocess.run(
            [sys.executable, "-m", "services.pdf_worker"], input=data,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=timeout,
            cwd=ROOT, creationflags=flags, check=False,
        )
        value = json.loads(result.stdout)
        if value.get("error"):
            raise AppError(value.get("code", "INVALID_PDF"), value["error"])
        if result.returncode != 0 or not isinstance(value.get("pages"), list):
            raise ValueError("worker protocol")
        return value
    except subprocess.TimeoutExpired:
        raise AppError("EXTRACTION_TIMEOUT", "PDF 추출 시간이 초과되었습니다. 더 작은 문서를 사용해 주세요.", 408) from None
    except AppError:
        raise
    except Exception:
        raise AppError("EXTRACTION_FAILED", "PDF 추출을 완료하지 못했습니다. 의존성과 파일 형식을 확인해 주세요.") from None

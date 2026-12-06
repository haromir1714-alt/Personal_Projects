import re
import unicodedata

from .errors import AppError

CHUNK_CHARS = 4000
MAX_CHUNKS = 10
MODES = {"normal": "일반 요약", "brief": "간단 요약"}


def clean(value, maximum):
    if not isinstance(value, str):
        raise AppError("INVALID_RESULT", "모델 결과의 텍스트 형식이 올바르지 않습니다.", 502)
    text = unicodedata.normalize("NFC", value).strip()
    if not text or len(text) > maximum or any(ord(ch) < 32 and ch not in "\n\t" for ch in text):
        raise AppError("INVALID_RESULT", "모델 결과의 길이나 형식이 올바르지 않습니다.", 502)
    return text


def compact(value):
    return " ".join(unicodedata.normalize("NFC", value).split())


def make_chunks(document, start, end, mode):
    count = document["totalPages"]
    if type(start) is not int or type(end) is not int or not 1 <= start <= end <= count or mode not in MODES:
        raise AppError("INVALID_RANGE", "요약 방식과 페이지 범위를 확인해 주세요.")
    fragments, empty = [], []
    for page in document["pages"][start - 1:end]:
        value = compact(page["text"])
        if not value:
            empty.append(page["number"])
        for offset in range(0, len(value), CHUNK_CHARS):
            fragments.append({"page": page["number"], "text": value[offset:offset + CHUNK_CHARS]})
    if not fragments:
        raise AppError("NO_SELECTED_TEXT", "선택한 범위에 읽을 수 있는 텍스트가 없습니다.")
    chunks, current, size = [], [], 0
    for fragment in fragments:
        if current and size + len(fragment["text"]) > CHUNK_CHARS:
            chunks.append(current)
            current, size = [], 0
        current.append(fragment)
        size += len(fragment["text"])
    if current:
        chunks.append(current)
    if len(chunks) > MAX_CHUNKS:
        raise AppError("SUMMARY_LIMIT", "선택 범위가 너무 깁니다. 최대 10개 구간(구간당 4,000자)이므로 페이지 범위를 줄여 주세요.")
    return chunks, empty


def validate_notes(value, chunk, offset=0):
    if not isinstance(value, dict) or not isinstance(value.get("points"), list) or not 1 <= len(value["points"]) <= 3:
        raise AppError("INVALID_NOTES", "구간 요약 결과 형식이 올바르지 않습니다.", 502)
    notes = []
    for point in value["points"]:
        if not isinstance(point, dict) or type(point.get("page")) is not int:
            raise AppError("INVALID_CITATION", "인용 페이지 형식이 올바르지 않습니다.", 502)
        quote = clean(point.get("quote"), 160)
        if len(compact(quote)) < 8 or not any(part["page"] == point["page"] and compact(quote) in compact(part["text"]) for part in chunk):
            raise AppError("INVALID_CITATION", "모델이 제시한 인용문을 해당 원문 구간에서 찾지 못했습니다. 다시 시도해 주세요.", 502)
        notes.append({"id": f"N{offset + len(notes) + 1:03d}", "page": point["page"], "quote": quote, "text": clean(point.get("text"), 220)})
    return notes


def validate_summary(value, notes, mode):
    if not isinstance(value, dict) or not isinstance(value.get("highlights"), list) or not 1 <= len(value["highlights"]) <= (3 if mode == "brief" else 6):
        raise AppError("INVALID_SUMMARY", "최종 요약 결과 형식이 올바르지 않습니다.", 502)
    known = {note["id"]: note for note in notes}

    def item(raw, maximum):
        if not isinstance(raw, dict) or not isinstance(raw.get("sources"), list) or not 1 <= len(raw["sources"]) <= 3:
            raise AppError("INVALID_CITATION", "최종 요약의 근거 목록이 올바르지 않습니다.", 502)
        refs = raw["sources"]
        if any(not isinstance(ref, str) or ref not in known for ref in refs) or len(set(refs)) != len(refs):
            raise AppError("INVALID_CITATION", "존재하지 않는 구간을 인용한 요약은 사용하지 않습니다.", 502)
        return {"text": clean(raw.get("text"), maximum), "sources": list(refs)}

    return {"overview": item(value.get("overview"), 350 if mode == "brief" else 700),
            "highlights": [item(raw, 240 if mode == "brief" else 500) for raw in value["highlights"]],
            "evidence": [{**note} for note in notes]}

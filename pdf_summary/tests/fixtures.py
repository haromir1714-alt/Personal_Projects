import io
import textwrap
from types import SimpleNamespace
from pypdf import PdfWriter
from pypdf.generic import DictionaryObject, NameObject, ArrayObject, NumberObject, DecodedStreamObject

TEXT = "The library opens at 09:00 and closes at 18:00 on weekdays. Members may borrow three books for fourteen days."


def make_pdf(texts=(TEXT, "The library is closed on public holidays. Online renewals are available before the due date."), encrypted=False):
    writer = PdfWriter()
    font = writer._add_object(DictionaryObject({NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/Type1"), NameObject("/BaseFont"): NameObject("/Helvetica")}))
    for text in texts:
        page = writer.add_blank_page(width=595, height=842)
        page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})})
        lines = textwrap.wrap(text, width=78) or [""]
        commands = []
        for index, line in enumerate(lines):
            escaped = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            commands.append(("0 -18 Td " if index else "") + f"({escaped}) Tj")
        stream = DecodedStreamObject()
        stream.set_data(("BT /F1 12 Tf 50 760 Td " + " ".join(commands) + " ET").encode("ascii"))
        page[NameObject("/Contents")] = writer._add_object(stream)
    if encrypted:
        writer.encrypt("test-password")
    target = io.BytesIO()
    writer.write(target)
    return target.getvalue()


def korean_pdf():
    phrase = "도서관은 평일 오전 아홉 시에 문을 엽니다."
    chars = sorted(set(phrase))
    mapping = {char: index + 1 for index, char in enumerate(chars)}
    pairs = "\n".join(f"<{mapping[char]:04X}> <{char.encode('utf-16-be').hex().upper()}>" for char in chars)
    cmap = f"/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /TestUnicode def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange {len(chars)} beginbfchar {pairs} endbfchar endcmap CMapName currentdict /CMap defineresource pop end end"
    writer = PdfWriter()
    unicode_map = DecodedStreamObject()
    unicode_map.set_data(cmap.encode("ascii"))
    cid = DictionaryObject({NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/CIDFontType0"), NameObject("/BaseFont"): NameObject("/HeiseiMin-W3"), NameObject("/CIDSystemInfo"): DictionaryObject({NameObject("/Registry"): NameObject("/Adobe"), NameObject("/Ordering"): NameObject("/Identity"), NameObject("/Supplement"): NumberObject(0)})})
    font = DictionaryObject({NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/Type0"), NameObject("/BaseFont"): NameObject("/HeiseiMin-W3"), NameObject("/Encoding"): NameObject("/Identity-H"), NameObject("/DescendantFonts"): ArrayObject([writer._add_object(cid)]), NameObject("/ToUnicode"): writer._add_object(unicode_map)})
    page = writer.add_blank_page(width=595, height=842)
    page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): DictionaryObject({NameObject("/F1"): writer._add_object(font)})})
    content = DecodedStreamObject()
    encoded = "".join(f"{mapping[char]:04X}" for char in phrase)
    content.set_data(f"BT /F1 12 Tf 50 760 Td <{encoded}> Tj ET".encode("ascii"))
    page[NameObject("/Contents")] = writer._add_object(content)
    target = io.BytesIO()
    writer.write(target)
    return target.getvalue(), phrase


def document():
    return {"totalPages": 2, "characters": len(TEXT) + 80, "emptyPages": [], "pages": [{"number": 1, "text": TEXT}, {"number": 2, "text": "The library is closed on public holidays. Online renewals are available before the due date."}]}


class FakeAI:
    def __init__(self):
        self.config = SimpleNamespace(model="synthetic-test-model")
        self.calls = []

    def verify(self):
        return {"details": {"format": "gguf"}, "capabilities": ["completion"]}

    def status(self):
        return {"ready": True, "model": self.config.model, "message": "합성 테스트 모델"}

    def generate(self, system, payload, schema, *, detail, cancelled):
        self.calls.append((system, payload, schema))
        if "fragments" in payload:
            part = payload["fragments"][0]
            return {"points": [{"page": part["page"], "quote": part["text"][:100], "text": "도서관 이용 시간과 대출 조건을 안내합니다."}]}
        ref = payload["notes"][0]["id"]
        return {"overview": {"text": "도서관 운영과 이용 조건 안내입니다.", "sources": [ref]}, "highlights": [{"text": "운영 시간과 이용 조건을 원문에서 확인할 수 있습니다.", "sources": [ref]}]}

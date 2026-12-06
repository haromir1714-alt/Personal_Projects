import subprocess
import unittest
from unittest.mock import patch

from services.errors import AppError
from services.pdf_reader import extract_bytes, extract_pdf, MAX_FILE_BYTES
from tests.fixtures import make_pdf, korean_pdf, TEXT


class ReaderTests(unittest.TestCase):
    def test_english_pages(self):
        result = extract_bytes(make_pdf())
        self.assertEqual(result["totalPages"], 2)
        self.assertIn("09:00", result["pages"][0]["text"])
        self.assertIn("public holidays", result["pages"][1]["text"])

    def test_korean_unicode_map(self):
        data, phrase = korean_pdf()
        self.assertIn(phrase, extract_bytes(data)["pages"][0]["text"])

    def test_separate_worker(self):
        result = extract_pdf(make_pdf())
        self.assertEqual(result["totalPages"], 2)
        self.assertIn("three books", result["pages"][0]["text"])

    def test_empty_page_is_reported(self):
        result = extract_bytes(make_pdf((TEXT, "")))
        self.assertEqual(result["emptyPages"], [2])

    def test_no_text_and_encryption(self):
        with self.assertRaises(AppError) as error:
            extract_bytes(make_pdf(("",)))
        self.assertEqual(error.exception.code, "NO_TEXT")
        with self.assertRaises(AppError) as error:
            extract_bytes(make_pdf(encrypted=True))
        self.assertEqual(error.exception.code, "ENCRYPTED")

    def test_bad_file_and_size(self):
        for value in (b"", b"not pdf", b"%PDF-broken", b"x" * (MAX_FILE_BYTES + 1)):
            with self.assertRaises(AppError):
                extract_bytes(value)

    def test_page_and_text_limits(self):
        with self.assertRaises(AppError) as error:
            extract_bytes(make_pdf(("page",) * 101))
        self.assertEqual(error.exception.code, "PAGE_LIMIT")
        with self.assertRaises(AppError) as error:
            extract_bytes(make_pdf(("a" * 30001,)))
        self.assertEqual(error.exception.code, "TEXT_LIMIT")

    def test_worker_timeout_and_bad_protocol(self):
        with patch("services.pdf_reader.subprocess.run", side_effect=subprocess.TimeoutExpired("worker", 25)):
            with self.assertRaises(AppError) as error:
                extract_pdf(make_pdf())
            self.assertEqual(error.exception.code, "EXTRACTION_TIMEOUT")
        with patch("services.pdf_reader.subprocess.run") as run:
            run.return_value.stdout = b"invalid protocol"
            with self.assertRaises(AppError):
                extract_pdf(make_pdf())


if __name__ == "__main__":
    unittest.main()

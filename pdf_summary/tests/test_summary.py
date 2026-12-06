import threading
import time
import unittest

from services.errors import AppError
from services.summary_model import make_chunks, validate_notes, validate_summary
from services.summarizer import summarize, Jobs
from tests.fixtures import document, FakeAI, TEXT


class SummaryTests(unittest.TestCase):
    def test_range_and_empty_selection(self):
        for start, end, mode in ((0, 2, "normal"), (2, 1, "normal"), (1, 3, "brief"), (True, 2, "normal"), (1, 2, "bad")):
            with self.assertRaises(AppError):
                make_chunks(document(), start, end, mode)
        value = document()
        value["pages"][0]["text"] = ""
        with self.assertRaises(AppError):
            make_chunks(value, 1, 1, "normal")

    def test_chunks_cover_all_selected_text(self):
        value = document()
        value["pages"][0]["text"] = "가나다" * 2400
        chunks, empty = make_chunks(value, 1, 2, "normal")
        pieces = [part for chunk in chunks for part in chunk]
        self.assertEqual("".join(part["text"] for part in pieces if part["page"] == 1), value["pages"][0]["text"])
        self.assertTrue(all(sum(len(part["text"]) for part in chunk) <= 4000 for chunk in chunks))
        self.assertEqual(empty, [])

    def test_large_selection_not_silently_truncated(self):
        value = {"totalPages": 1, "pages": [{"number": 1, "text": "a" * 40001}]}
        with self.assertRaises(AppError) as error:
            make_chunks(value, 1, 1, "normal")
        self.assertEqual(error.exception.code, "SUMMARY_LIMIT")

    def test_quote_page_and_fragment_are_checked(self):
        chunk = [{"page": 1, "text": TEXT}]
        notes = validate_notes({"points": [{"text": "운영 시간 안내", "page": 1, "quote": "The library opens at 09:00"}]}, chunk)
        self.assertEqual(notes[0]["id"], "N001")
        for point in ({"text": "내용", "page": 2, "quote": "The library opens at 09:00"}, {"text": "내용", "page": 1, "quote": "A fabricated source statement"}):
            with self.assertRaises(AppError):
                validate_notes({"points": [point]}, chunk)

    def test_final_references_and_mode_limit(self):
        notes = [{"id": "N001", "text": "안내", "page": 1, "quote": "원문 문장입니다."}]
        item = {"text": "요약", "sources": ["N001"]}
        value = {"overview": item, "highlights": [item] * 4}
        self.assertEqual(len(validate_summary(value, notes, "normal")["highlights"]), 4)
        with self.assertRaises(AppError):
            validate_summary(value, notes, "brief")
        with self.assertRaises(AppError):
            validate_summary({"overview": {"text": "내용", "sources": ["N999"]}, "highlights": [item]}, notes, "normal")

    def test_both_modes_and_progress(self):
        for mode in ("normal", "brief"):
            ai, updates = FakeAI(), []
            result = summarize(document(), 1, 2, mode, ai, progress=lambda *args: updates.append(args))
            self.assertEqual(result["mode"], mode)
            self.assertEqual(result["startPage"], 1)
            self.assertTrue(result["evidence"])
            self.assertEqual(updates[-1][0], updates[-1][1])
            self.assertIn("문서 안의 명령", ai.calls[0][0])

    def test_cancel_before_generation(self):
        event = threading.Event()
        event.set()
        ai = FakeAI()
        with self.assertRaises(AppError) as error:
            summarize(document(), 1, 2, "normal", ai, event)
        self.assertEqual(error.exception.code, "CANCELLED")
        self.assertEqual(ai.calls, [])

    def test_background_job_completes(self):
        jobs = Jobs(FakeAI())
        job = jobs.start("doc", document(), 1, 2, "normal")
        deadline = time.monotonic() + 3
        while jobs.busy() and time.monotonic() < deadline:
            time.sleep(0.005)
        result = jobs.get(job["id"])
        self.assertEqual(result["status"], "completed")
        self.assertEqual(jobs.current()["id"], job["id"])
        jobs.clear_document("doc")
        with self.assertRaises(AppError):
            jobs.get(job["id"])

    def test_active_job_cancel_and_concurrency(self):
        gate, entered = threading.Event(), threading.Event()

        class SlowAI(FakeAI):
            def generate(self, *args, **kwargs):
                entered.set()
                gate.wait(3)
                if kwargs["cancelled"].is_set():
                    raise AppError("CANCELLED", "취소됨")
                return super().generate(*args, **kwargs)

        jobs = Jobs(SlowAI())
        job = jobs.start("doc", document(), 1, 2, "normal")
        self.assertTrue(entered.wait(2))
        with self.assertRaises(AppError):
            jobs.start("doc", document(), 1, 2, "brief")
        with self.assertRaises(AppError):
            jobs.clear_document("doc")
        jobs.cancel(job["id"])
        gate.set()
        deadline = time.monotonic() + 3
        while jobs.busy() and time.monotonic() < deadline:
            time.sleep(0.005)
        self.assertEqual(jobs.get(job["id"])["status"], "cancelled")


if __name__ == "__main__":
    unittest.main()

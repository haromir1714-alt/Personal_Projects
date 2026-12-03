"""Draw one handwritten line with a mouse and recognize it with the CRNN."""

from __future__ import annotations

import tkinter as tk
from pathlib import Path
from tkinter import messagebox

import torch
from PIL import Image, ImageChops, ImageDraw

from infer import DEFAULT_CHECKPOINT, load_model, preprocess_image, recognize


CANVAS_WIDTH = 1000
CANVAS_HEIGHT = 220
PEN_WIDTH = 7
OUTPUT_DIR = Path("reports/inference")


class MouseOCR:
    def __init__(self, root: tk.Tk) -> None:
        self.root = root
        root.title("English + Digit Handwriting OCR")
        root.resizable(False, False)

        self.canvas = tk.Canvas(
            root,
            width=CANVAS_WIDTH,
            height=CANVAS_HEIGHT,
            bg="white",
            cursor="pencil",
            highlightthickness=1,
            highlightbackground="#888888",
        )
        self.canvas.pack(padx=16, pady=(16, 8))
        self.canvas.bind("<ButtonPress-1>", self.start_stroke)
        self.canvas.bind("<B1-Motion>", self.draw_stroke)
        self.canvas.bind("<ButtonRelease-1>", self.end_stroke)

        controls = tk.Frame(root)
        controls.pack(fill="x", padx=16, pady=8)
        tk.Button(controls, text="인식", width=14, command=self.run_ocr).pack(
            side="left", padx=(0, 8)
        )
        tk.Button(controls, text="지우기", width=14, command=self.clear).pack(
            side="left"
        )

        self.result = tk.StringVar(value="여기에 영어와 숫자를 한 줄로 써 주세요.")
        tk.Label(
            root,
            textvariable=self.result,
            font=("Arial", 16),
            anchor="w",
            wraplength=CANVAS_WIDTH,
        ).pack(fill="x", padx=16, pady=(4, 8))

        self.status = tk.StringVar(value="검은색 펜 · 한 줄 입력 · 공백은 간격으로 표현")
        tk.Label(root, textvariable=self.status, anchor="w").pack(
            fill="x", padx=16, pady=(0, 16)
        )

        self.image = Image.new("L", (CANVAS_WIDTH, CANVAS_HEIGHT), 255)
        self.pen = ImageDraw.Draw(self.image)
        self.last_point: tuple[int, int] | None = None
        self.has_ink = False
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.model = None
        self.tokenizer = None

    def point(self, event: tk.Event) -> tuple[int, int]:
        return (
            max(0, min(CANVAS_WIDTH - 1, event.x)),
            max(0, min(CANVAS_HEIGHT - 1, event.y)),
        )

    def dot(self, x: int, y: int) -> None:
        r = PEN_WIDTH // 2
        self.canvas.create_oval(x - r, y - r, x + r, y + r, fill="black", outline="black")
        self.pen.ellipse((x - r, y - r, x + r, y + r), fill=0)

    def start_stroke(self, event: tk.Event) -> None:
        self.last_point = self.point(event)
        self.dot(*self.last_point)
        self.has_ink = True

    def draw_stroke(self, event: tk.Event) -> None:
        current = self.point(event)
        if self.last_point is None:
            self.start_stroke(event)
            return
        self.canvas.create_line(
            *self.last_point, *current, fill="black", width=PEN_WIDTH,
            capstyle=tk.ROUND, joinstyle=tk.ROUND, smooth=True,
        )
        self.pen.line((*self.last_point, *current), fill=0, width=PEN_WIDTH)
        self.dot(*current)
        self.last_point = current

    def end_stroke(self, _event: tk.Event) -> None:
        self.last_point = None

    def clear(self) -> None:
        self.canvas.delete("all")
        self.image = Image.new("L", (CANVAS_WIDTH, CANVAS_HEIGHT), 255)
        self.pen = ImageDraw.Draw(self.image)
        self.last_point = None
        self.has_ink = False
        self.result.set("여기에 영어와 숫자를 한 줄로 써 주세요.")
        self.status.set("검은색 펜 · 한 줄 입력 · 공백은 간격으로 표현")

    def crop_ink(self) -> Image.Image:
        difference = ImageChops.difference(
            self.image, Image.new("L", self.image.size, 255)
        )
        bounds = difference.getbbox()
        if bounds is None:
            raise ValueError("먼저 글씨를 써 주세요.")
        left, top, right, bottom = bounds
        pad = max(12, round((bottom - top) * 0.15))
        box = (
            max(0, left - pad), max(0, top - pad),
            min(CANVAS_WIDTH, right + pad), min(CANVAS_HEIGHT, bottom + pad),
        )
        return self.image.crop(box)

    def run_ocr(self) -> None:
        if not self.has_ink:
            self.status.set("먼저 글씨를 써 주세요.")
            return

        self.status.set("인식 중...")
        self.root.update_idletasks()
        try:
            OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
            original_path = OUTPUT_DIR / "mouse_original.png"
            cropped_path = OUTPUT_DIR / "mouse_cropped.png"
            self.image.save(original_path)
            self.crop_ink().save(cropped_path)

            tensor, preview, _ = preprocess_image(cropped_path)
            preview.save(OUTPUT_DIR / "last_preprocessed.png")
            if self.model is None:
                self.model, self.tokenizer, _ = load_model(
                    DEFAULT_CHECKPOINT, self.device
                )
            text, steps, _ = recognize(
                self.model, self.tokenizer, tensor, self.device
            )
            self.result.set(f"인식 결과: {text if text else '(빈 결과)'}")
            self.status.set(
                f"모델 입력: {preview.width}×{preview.height} · "
                f"CTC 길이: {steps} · 전처리: {OUTPUT_DIR / 'last_preprocessed.png'}"
            )
        except Exception as exc:
            self.status.set("인식에 실패했습니다.")
            messagebox.showerror("OCR 오류", str(exc), parent=self.root)


def main() -> None:
    root = tk.Tk()
    MouseOCR(root)
    root.mainloop()


if __name__ == "__main__":
    main()

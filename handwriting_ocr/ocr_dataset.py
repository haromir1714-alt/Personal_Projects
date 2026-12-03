from __future__ import annotations

import csv
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageOps
from torch.utils.data import Dataset

from tokenizer import OCRTokenizer


class OCRDataset(Dataset):
    """
    Load synthetic OCR images and labels.csv.

    Expected structure:

        split/
        ├── images/
        │   ├── 000000.png
        │   └── ...
        └── labels.csv
    """

    def __init__(
        self,
        split_dir: str | Path,
        tokenizer: OCRTokenizer,
    ) -> None:
        self.split_dir = Path(split_dir)
        self.tokenizer = tokenizer

        labels_path = (
            self.split_dir
            / "labels.csv"
        )

        if not labels_path.exists():
            raise FileNotFoundError(
                f"labels.csv not found: {labels_path}"
            )

        self.samples: list[
            tuple[Path, str]
        ] = []

        with labels_path.open(
            "r",
            encoding="utf-8",
            newline="",
        ) as file:
            reader = csv.DictReader(file)

            for row in reader:
                image_path = (
                    self.split_dir
                    / row["image"]
                )

                text = row["text"]

                # Validate text immediately.
                self.tokenizer.encode(text)

                self.samples.append(
                    (
                        image_path,
                        text,
                    )
                )

        if not self.samples:
            raise RuntimeError(
                f"No samples found in {labels_path}"
            )

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(
        self,
        index: int,
    ) -> dict:
        image_path, text = self.samples[index]

        if not image_path.exists():
            raise FileNotFoundError(
                f"Image not found: {image_path}"
            )

        image = Image.open(
            image_path
        ).convert("L")

        # Improve consistency of the grayscale range.
        image = ImageOps.autocontrast(
            image
        )

        # PIL -> float32 tensor
        # Shape:
        #     [1, H, W]
        #
        # Pixel range:
        #     0.0 ~ 1.0
        image_array = np.asarray(
            image,
            dtype=np.float32,
        ).copy()

        image_tensor = torch.from_numpy(
            image_array
        )

        image_tensor = (
            image_tensor
            / 255.0
        )

        image_tensor = image_tensor.unsqueeze(
            0
        )

        target = torch.tensor(
            self.tokenizer.encode(text),
            dtype=torch.long,
        )

        return {
            "image": image_tensor,
            "text": text,
            "target": target,
            "width": image.width,
            "path": str(image_path),
        }


def create_collate_fn(
    tokenizer: OCRTokenizer,
):
    """
    Create a collate function for variable-width OCR images.

    Images have the same height but different widths.
    Each batch is padded to the widest image.
    """

    def collate_fn(
        batch: list[dict],
    ) -> dict:

        batch_size = len(batch)

        if batch_size == 0:
            raise ValueError(
                "Empty batch received."
            )

        heights = [
            sample["image"].shape[1]
            for sample in batch
        ]

        if len(set(heights)) != 1:
            raise ValueError(
                "All images in a batch must "
                "have the same height."
            )

        height = heights[0]

        widths = torch.tensor(
            [
                sample["width"]
                for sample in batch
            ],
            dtype=torch.long,
        )

        max_width = int(
            widths.max().item()
        )

        # White padding because our current OCR images
        # use black handwriting on a white background.
        images = torch.ones(
            (
                batch_size,
                1,
                height,
                max_width,
            ),
            dtype=torch.float32,
        )

        for index, sample in enumerate(batch):
            image = sample["image"]

            width = image.shape[-1]

            images[
                index,
                :,
                :,
                :width,
            ] = image

        target_lengths = torch.tensor(
            [
                len(sample["target"])
                for sample in batch
            ],
            dtype=torch.long,
        )

        # CTCLoss accepts all targets concatenated
        # into a single 1-D tensor.
        targets = torch.cat(
            [
                sample["target"]
                for sample in batch
            ],
            dim=0,
        )

        texts = [
            sample["text"]
            for sample in batch
        ]

        paths = [
            sample["path"]
            for sample in batch
        ]

        return {
            "images": images,
            "widths": widths,
            "targets": targets,
            "target_lengths": target_lengths,
            "texts": texts,
            "paths": paths,
        }

    return collate_fn
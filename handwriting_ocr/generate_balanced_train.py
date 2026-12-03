from __future__ import annotations

import csv
import shutil
from pathlib import Path

from tqdm import tqdm

from synthetic_sentences import (
    SyntheticSentenceDataset,
)


# --------------------------------------------------
# Configuration
# --------------------------------------------------

DATA_ROOT = Path(
    "data/raw"
)

OUTPUT_DIR = Path(
    "data/synthetic/train"
)

TRAIN_SIZE = 10_000

SEED = 42


def main() -> None:
    print("=" * 60)
    print("Balanced synthetic training generator")
    print("=" * 60)

    print(
        f"Samples: {TRAIN_SIZE:,}"
    )

    print(
        f"Output: {OUTPUT_DIR.resolve()}"
    )

    # --------------------------------------------------
    # Prepare output directory
    # --------------------------------------------------

    images_dir = (
        OUTPUT_DIR
        / "images"
    )

    if images_dir.exists():
        shutil.rmtree(
            images_dir
        )

    images_dir.mkdir(
        parents=True,
        exist_ok=True,
    )

    labels_path = (
        OUTPUT_DIR
        / "labels.csv"
    )

    # --------------------------------------------------
    # Dataset
    # --------------------------------------------------

    dataset = SyntheticSentenceDataset(
        root=DATA_ROOT,
        size=TRAIN_SIZE,
        seed=SEED,
        image_height=64,

        # Training data uses the official
        # EMNIST training split.
        emnist_train=True,

        # Training uses the entire EMNIST
        # train character pool.
        emnist_partition="all",
    )

    # --------------------------------------------------
    # Generate images + CSV labels
    # --------------------------------------------------

    with labels_path.open(
        "w",
        encoding="utf-8",
        newline="",
    ) as csv_file:

        writer = csv.writer(
            csv_file
        )

        writer.writerow(
            [
                "image",
                "text",
                "split",
                "source",
            ]
        )

        for index in tqdm(
            range(len(dataset)),
            desc="train",
        ):
            image, text = dataset[
                index
            ]

            filename = (
                f"{index:06d}.png"
            )

            image_path = (
                images_dir
                / filename
            )

            image.save(
                image_path
            )

            relative_path = (
                Path("images")
                / filename
            )

            writer.writerow(
                [
                    relative_path.as_posix(),
                    text,
                    "train",
                    "emnist_byclass_balanced_synthetic",
                ]
            )

    # --------------------------------------------------
    # Summary
    # --------------------------------------------------

    print()
    print("=" * 60)
    print("BALANCED TRAIN GENERATION COMPLETE")
    print("=" * 60)

    print(
        f"Images: {TRAIN_SIZE:,}"
    )

    print(
        f"Labels: {labels_path.resolve()}"
    )

    print()
    print(
        "Validation and test directories "
        "were not modified."
    )


if __name__ == "__main__":
    main()
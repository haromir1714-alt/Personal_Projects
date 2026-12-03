from __future__ import annotations

import csv
import shutil
from pathlib import Path

from tqdm import tqdm

from synthetic_sentences import SyntheticSentenceDataset


DATA_ROOT = Path(
    "data/raw"
)

OUTPUT_DIR = Path(
    "data/synthetic/test_balanced"
)

TEST_SIZE = 1000

SEED = 300_000


def main() -> None:
    print("=" * 60)
    print("Balanced OCR stress-test generator")
    print("=" * 60)

    print(
        f"Samples: {TEST_SIZE:,}"
    )

    print(
        f"Output: {OUTPUT_DIR.resolve()}"
    )

    images_dir = (
        OUTPUT_DIR
        / "images"
    )

    if OUTPUT_DIR.exists():
        shutil.rmtree(
            OUTPUT_DIR
        )

    images_dir.mkdir(
        parents=True,
        exist_ok=True,
    )

    labels_path = (
        OUTPUT_DIR
        / "labels.csv"
    )

    dataset = SyntheticSentenceDataset(
        root=DATA_ROOT,
        size=TEST_SIZE,
        seed=SEED,
        image_height=64,

        # Never use EMNIST train data
        # for this evaluation set.
        emnist_train=False,

        # Use the strict held-out test pool.
        emnist_partition="test",
    )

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
            desc="test_balanced",
        ):
            image, text = dataset[
                index
            ]

            filename = (
                f"{index:06d}.png"
            )

            image.save(
                images_dir
                / filename
            )

            relative_path = (
                Path("images")
                / filename
            )

            writer.writerow(
                [
                    relative_path.as_posix(),
                    text,
                    "test_balanced",
                    "emnist_byclass_balanced_test",
                ]
            )

    print()
    print("=" * 60)
    print("BALANCED TEST GENERATION COMPLETE")
    print("=" * 60)

    print(
        f"Images: {TEST_SIZE:,}"
    )

    print(
        f"Labels: {labels_path.resolve()}"
    )

    print()
    print(
        "Existing strict test set was not modified."
    )


if __name__ == "__main__":
    main()
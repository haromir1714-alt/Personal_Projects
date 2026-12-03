from __future__ import annotations

import csv
import shutil
from pathlib import Path

from tqdm import tqdm

from synthetic_sentences import SyntheticSentenceDataset


DATA_ROOT = Path("data/raw")
OUTPUT_ROOT = Path("data/synthetic")

SPLITS = {
    "train": {
        "size": 5000,
        "seed": 42,
        "emnist_train": True,
        "emnist_partition": "all",
    },
    "val": {
        "size": 500,
        "seed": 100_000,
        "emnist_train": False,
        "emnist_partition": "val",
    },
    "test": {
        "size": 500,
        "seed": 200_000,
        "emnist_train": False,
        "emnist_partition": "test",
    },
}


def prepare_output_directory(
    output_dir: Path,
) -> Path:
    """
    Prepare a clean output directory for one dataset split.
    """

    if output_dir.exists():
        shutil.rmtree(output_dir)

    images_dir = output_dir / "images"

    images_dir.mkdir(
        parents=True,
        exist_ok=True,
    )

    return images_dir


def generate_split(
    split_name: str,
    size: int,
    seed: int,
    emnist_train: bool,
    emnist_partition: str,
) -> None:
    """
    Generate one synthetic OCR dataset split.

    Output:

        split/
        ├── images/
        │   ├── 000000.png
        │   ├── 000001.png
        │   └── ...
        └── labels.csv
    """

    print()
    print("=" * 60)
    print(f"Generating {split_name} split")
    print(f"Samples: {size:,}")
    print(f"Seed: {seed}")
    print("=" * 60)

    split_dir = OUTPUT_ROOT / split_name

    images_dir = prepare_output_directory(
        split_dir
    )

    dataset = SyntheticSentenceDataset(
    root=DATA_ROOT,
    size=size,
    seed=seed,
    image_height=64,
    emnist_train=emnist_train,
    emnist_partition=emnist_partition,
    )
    labels_path = split_dir / "labels.csv"

    with labels_path.open(
        "w",
        encoding="utf-8",
        newline="",
    ) as csv_file:

        writer = csv.writer(csv_file)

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
            desc=split_name,
        ):
            image, text = dataset[index]

            filename = f"{index:06d}.png"

            image_path = (
                images_dir
                / filename
            )

            image.save(
                image_path
            )

            relative_image_path = (
                Path("images")
                / filename
            )

            writer.writerow(
                [
                    relative_image_path.as_posix(),
                    text,
                    split_name,
                    "emnist_byclass_synthetic",
                ]
            )

    print(
        f"{split_name}: generated "
        f"{size:,} samples"
    )

    print(
        f"Images: {images_dir.resolve()}"
    )

    print(
        f"Labels: {labels_path.resolve()}"
    )


def main() -> None:
    OUTPUT_ROOT.mkdir(
        parents=True,
        exist_ok=True,
    )

    total = sum(
        config["size"]
        for config in SPLITS.values()
    )

    print("=" * 60)
    print("Synthetic handwriting OCR dataset generator")
    print("=" * 60)

    print(
        f"Output directory: "
        f"{OUTPUT_ROOT.resolve()}"
    )

    print(
        f"Total samples to generate: "
        f"{total:,}"
    )

    for split_name, config in SPLITS.items():
        generate_split(
        split_name=split_name,
        size=config["size"],
        seed=config["seed"],
        emnist_train=config["emnist_train"],
        emnist_partition=config[
            "emnist_partition"
        ],
    )

    print()
    print("=" * 60)
    print("Dataset generation complete")
    print("=" * 60)

    print()
    print("Generated structure:")

    for split_name in SPLITS:
        print(
            f"  {split_name}/images/"
        )

        print(
            f"  {split_name}/labels.csv"
        )


if __name__ == "__main__":
    main()
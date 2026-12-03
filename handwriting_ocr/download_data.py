from __future__ import annotations

import string
from pathlib import Path

from torchvision import datasets


EXPECTED_CLASSES = list(
    string.digits
    + string.ascii_uppercase
    + string.ascii_lowercase
)


def validate_emnist(dataset: datasets.EMNIST, split_name: str) -> None:
    """Validate basic properties of the EMNIST ByClass dataset."""

    targets = dataset.targets

    unique_targets = sorted(
        set(int(target) for target in targets.tolist())
    )

    print(f"\n[{split_name}]")
    print(f"Samples: {len(dataset):,}")
    print(f"Unique target classes: {len(unique_targets)}")
    print(f"Target range: {min(unique_targets)} ~ {max(unique_targets)}")

    if len(unique_targets) != 62:
        raise RuntimeError(
            f"{split_name}: expected 62 classes, "
            f"but found {len(unique_targets)}."
        )

    if unique_targets != list(range(62)):
        raise RuntimeError(
            f"{split_name}: target IDs are not 0~61."
        )

    print("Class validation: OK")


def download_emnist(root: Path) -> None:
    """Download and validate EMNIST ByClass."""

    print("=" * 60)
    print("EMNIST ByClass")
    print("Expected characters:")
    print("".join(EXPECTED_CLASSES))
    print("=" * 60)

    print("\nDownloading EMNIST ByClass train split...")

    train = datasets.EMNIST(
        root=str(root),
        split="byclass",
        train=True,
        download=True,
    )

    print("\nDownloading EMNIST ByClass test split...")

    test = datasets.EMNIST(
        root=str(root),
        split="byclass",
        train=False,
        download=True,
    )

    validate_emnist(train, "TRAIN")
    validate_emnist(test, "TEST")

    print("\nEMNIST ByClass download and validation complete.")


def main() -> None:
    root = Path("data/raw")

    root.mkdir(
        parents=True,
        exist_ok=True,
    )

    print(f"Dataset directory: {root.resolve()}\n")

    download_emnist(root)

    print("\nDataset preparation complete.")


if __name__ == "__main__":
    main()
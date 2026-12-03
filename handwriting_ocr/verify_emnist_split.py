from __future__ import annotations

from pathlib import Path

from emnist_chars import (
    BYCLASS_LABELS,
    EMNISTByClass,
)


def main() -> None:
    root = Path(
        "data/raw"
    )

    val_chars = EMNISTByClass(
        root=root,
        train=False,
        download=False,
        partition="val",
        partition_seed=12345,
    )

    test_chars = EMNISTByClass(
        root=root,
        train=False,
        download=False,
        partition="test",
        partition_seed=12345,
    )

    print("=" * 60)
    print("EMNIST val/test partition verification")
    print("=" * 60)

    total_val = 0
    total_test = 0
    total_overlap = 0

    for char in BYCLASS_LABELS:
        val_indices = set(
            val_chars.source_indices(
                char
            )
        )

        test_indices = set(
            test_chars.source_indices(
                char
            )
        )

        overlap = (
            val_indices
            & test_indices
        )

        total_val += len(
            val_indices
        )

        total_test += len(
            test_indices
        )

        total_overlap += len(
            overlap
        )

        if overlap:
            raise RuntimeError(
                f"Overlap detected for "
                f"{char!r}: "
                f"{len(overlap)} samples"
            )

    print(
        f"Validation source samples: "
        f"{total_val:,}"
    )

    print(
        f"Test source samples: "
        f"{total_test:,}"
    )

    print(
        f"Overlapping samples: "
        f"{total_overlap:,}"
    )

    expected_total = len(
        val_chars.dataset
    )

    actual_total = (
        total_val
        + total_test
    )

    print(
        f"Original EMNIST test samples: "
        f"{expected_total:,}"
    )

    print(
        f"Partitioned samples: "
        f"{actual_total:,}"
    )

    if actual_total != expected_total:
        raise RuntimeError(
            "Partition sizes do not add up "
            "to the original dataset."
        )

    print()
    print("=" * 60)
    print("SPLIT VERIFICATION PASSED")
    print("=" * 60)


if __name__ == "__main__":
    main()
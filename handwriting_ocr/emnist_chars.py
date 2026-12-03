from __future__ import annotations

import random
import string
from pathlib import Path
from typing import Dict, List

from PIL import Image
from torchvision import datasets


# EMNIST ByClass
# 0-9 + A-Z + a-z = 62 classes
BYCLASS_LABELS = list(
    string.digits
    + string.ascii_uppercase
    + string.ascii_lowercase
)


class EMNISTByClass:
    """
    Adapter for torchvision EMNIST ByClass.

    Supported characters:
        - digits:    0-9
        - uppercase: A-Z
        - lowercase: a-z

    Logical partitions:
        all:
            Use the complete torchvision split.

        val / test:
            Deterministically divide each character class
            into two non-overlapping pools.

    For our OCR baseline:

        synthetic train
            -> torchvision EMNIST train
            -> partition="all"

        synthetic val
            -> torchvision EMNIST test
            -> partition="val"

        synthetic test
            -> torchvision EMNIST test
            -> partition="test"

    This ensures that validation and test synthetic images
    cannot draw the same underlying EMNIST character sample.
    """

    VALID_PARTITIONS = {
        "all",
        "val",
        "test",
    }

    def __init__(
        self,
        root: str | Path,
        train: bool = True,
        download: bool = True,
        partition: str = "all",
        partition_seed: int = 12345,
    ) -> None:
        self.root = Path(root)
        self.train = bool(train)
        self.partition = partition
        self.partition_seed = int(
            partition_seed
        )

        if partition not in self.VALID_PARTITIONS:
            raise ValueError(
                "partition must be one of "
                f"{sorted(self.VALID_PARTITIONS)}, "
                f"got {partition!r}"
            )

        self.dataset = datasets.EMNIST(
            root=str(self.root),
            split="byclass",
            train=self.train,
            download=download,
        )

        if len(BYCLASS_LABELS) != 62:
            raise RuntimeError(
                f"Expected 62 EMNIST ByClass labels, "
                f"got {len(BYCLASS_LABELS)}."
            )

        full_char_to_indices: Dict[
            str,
            List[int],
        ] = {
            char: []
            for char in BYCLASS_LABELS
        }

        targets = self.dataset.targets.tolist()

        for index, target in enumerate(targets):
            target = int(target)

            if (
                target < 0
                or target >= len(BYCLASS_LABELS)
            ):
                raise RuntimeError(
                    f"Unexpected EMNIST target "
                    f"{target} at index {index}."
                )

            char = BYCLASS_LABELS[target]

            full_char_to_indices[
                char
            ].append(index)

        self.char_to_indices: Dict[
            str,
            List[int],
        ] = {}

        for target, char in enumerate(
            BYCLASS_LABELS
        ):
            indices = list(
                full_char_to_indices[char]
            )

            if partition == "all":
                selected_indices = indices

            else:
                # Shuffle each character class independently
                # using a deterministic seed.
                rng = random.Random(
                    self.partition_seed
                    + target
                )

                rng.shuffle(
                    indices
                )

                split_index = (
                    len(indices)
                    // 2
                )

                if partition == "val":
                    selected_indices = (
                        indices[:split_index]
                    )

                else:
                    selected_indices = (
                        indices[split_index:]
                    )

            self.char_to_indices[
                char
            ] = selected_indices

    def __len__(self) -> int:
        return sum(
            len(indices)
            for indices
            in self.char_to_indices.values()
        )

    def available_chars(self) -> List[str]:
        return [
            char
            for char, indices
            in self.char_to_indices.items()
            if indices
        ]

    def sample_count(
        self,
        char: str,
    ) -> int:
        indices = self.char_to_indices.get(
            char
        )

        if indices is None:
            raise KeyError(
                f"Character {char!r} is not part "
                f"of EMNIST ByClass."
            )

        return len(indices)

    def source_indices(
        self,
        char: str,
    ) -> tuple[int, ...]:
        """
        Return underlying torchvision dataset indices.

        Mainly used to verify that logical partitions
        do not overlap.
        """

        indices = self.char_to_indices.get(
            char
        )

        if indices is None:
            raise KeyError(
                f"Character {char!r} is not part "
                f"of EMNIST ByClass."
            )

        return tuple(indices)

    def get(
        self,
        char: str,
        index: int = 0,
    ) -> Image.Image:
        indices = self.char_to_indices.get(
            char
        )

        if not indices:
            raise KeyError(
                f"Character {char!r} is not available "
                f"in this EMNIST partition."
            )

        sample_index = indices[
            index % len(indices)
        ]

        image, target = self.dataset[
            sample_index
        ]

        expected_target = (
            BYCLASS_LABELS.index(char)
        )

        if int(target) != expected_target:
            raise RuntimeError(
                "EMNIST label mapping validation failed: "
                f"requested={char!r}, "
                f"expected_target={expected_target}, "
                f"actual_target={int(target)}"
            )

        image = image.convert("L")

        # Visually verified orientation correction.
        image = image.transpose(
            Image.Transpose.TRANSPOSE
        )

        return image
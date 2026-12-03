from __future__ import annotations

import random
from pathlib import Path
from typing import Iterator

from PIL import Image
from torch.utils.data import Sampler
from tqdm import tqdm


class WidthBucketBatchSampler(
    Sampler[list[int]]
):
    """
    Groups samples with similar image widths.

    Procedure:
        1. Sort all indices by width.
        2. Divide into large width-local buckets.
        3. Shuffle samples inside each bucket.
        4. Split each bucket into batches.
        5. Shuffle batch order.

    This preserves training randomness while greatly
    reducing horizontal padding waste.
    """

    def __init__(
        self,
        widths: list[int],
        batch_size: int,
        bucket_size_multiplier: int = 20,
        shuffle: bool = True,
        drop_last: bool = False,
        seed: int = 12345,
    ):
        if not widths:
            raise ValueError(
                "widths must not be empty."
            )

        if batch_size <= 0:
            raise ValueError(
                "batch_size must be positive."
            )

        if bucket_size_multiplier <= 0:
            raise ValueError(
                "bucket_size_multiplier must "
                "be positive."
            )

        self.widths = list(
            widths
        )

        self.batch_size = int(
            batch_size
        )

        self.bucket_size_multiplier = int(
            bucket_size_multiplier
        )

        self.shuffle = bool(
            shuffle
        )

        self.drop_last = bool(
            drop_last
        )

        self.seed = int(
            seed
        )

        self.epoch = 0

        self.bucket_size = (
            self.batch_size
            * self.bucket_size_multiplier
        )

    def set_epoch(
        self,
        epoch: int,
    ) -> None:

        self.epoch = int(
            epoch
        )

    def __len__(
        self,
    ) -> int:

        sample_count = len(
            self.widths
        )

        if self.drop_last:
            return (
                sample_count
                // self.batch_size
            )

        return (
            sample_count
            + self.batch_size
            - 1
        ) // self.batch_size

    def __iter__(
        self,
    ) -> Iterator[list[int]]:

        rng = random.Random(
            self.seed
            + self.epoch
        )

        sorted_indices = sorted(
            range(
                len(self.widths)
            ),
            key=lambda index:
                self.widths[
                    index
                ],
        )

        batches: list[
            list[int]
        ] = []

        for bucket_start in range(
            0,
            len(sorted_indices),
            self.bucket_size,
        ):
            bucket = sorted_indices[
                bucket_start:
                bucket_start
                + self.bucket_size
            ]

            if self.shuffle:
                rng.shuffle(
                    bucket
                )

            for batch_start in range(
                0,
                len(bucket),
                self.batch_size,
            ):
                batch = bucket[
                    batch_start:
                    batch_start
                    + self.batch_size
                ]

                if (
                    len(batch)
                    < self.batch_size
                    and self.drop_last
                ):
                    continue

                batches.append(
                    batch
                )

        if self.shuffle:
            rng.shuffle(
                batches
            )

        yield from batches


def read_dataset_widths(
    dataset,
    show_progress: bool = True,
) -> list[int]:
    """
    Read image widths directly from PNG headers.

    Expected dataset attributes:
        dataset.samples
        dataset.split_dir
    """

    if not hasattr(
        dataset,
        "samples",
    ):
        raise TypeError(
            "Dataset does not expose "
            "'samples'."
        )

    if not hasattr(
        dataset,
        "split_dir",
    ):
        raise TypeError(
            "Dataset does not expose "
            "'split_dir'."
        )

    split_dir = Path(
        dataset.split_dir
    )

    widths: list[int] = []

    iterator = dataset.samples

    if show_progress:
        iterator = tqdm(
            iterator,
            desc="Reading image widths",
        )

    for sample in iterator:

        image_path = (
            split_dir
            / sample["image"]
        )

        with Image.open(
            image_path
        ) as image:
            widths.append(
                int(
                    image.width
                )
            )

    if len(widths) != len(
        dataset
    ):
        raise RuntimeError(
            "Width count does not match "
            "dataset length."
        )

    return widths
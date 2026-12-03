from __future__ import annotations

import random
import string
from pathlib import Path
from typing import Sequence

from PIL import Image, ImageFilter, ImageOps
from torch.utils.data import Dataset

from emnist_chars import EMNISTByClass


# --------------------------------------------------
# Sample / manual sentence pool
# --------------------------------------------------

DEFAULT_SENTENCES = [
    "Hello AI 2026",
    "OpenAI 123",
    "Handwriting OCR",
    "Machine Learning 42",
    "Python AI 2026",
    "Hello World",
    "Test 123",
    "Deep Learning",
    "OCR Test 2026",
]


# --------------------------------------------------
# Word pool
# --------------------------------------------------

WORDS = [
    "Hello",
    "World",
    "Python",
    "OpenAI",
    "Machine",
    "Learning",
    "Deep",
    "Model",
    "Vision",
    "Text",
    "Image",
    "Data",
    "Train",
    "Test",
    "Code",
    "Computer",
    "Science",
    "Neural",
    "Network",
    "Digital",
    "System",
    "Program",
    "Input",
    "Output",
    "Random",
    "Number",
    "English",
    "Handwriting",
    "Recognition",
    "OCR",
]


# --------------------------------------------------
# Random text generation
# --------------------------------------------------

def generate_digit_token(
    rng: random.Random,
    min_length: int = 1,
    max_length: int = 8,
) -> str:
    """
    Generate a random digit sequence.

    Leading zeros are intentionally allowed.

    Examples:
        8
        042
        819573
    """

    length = rng.randint(
        min_length,
        max_length,
    )

    return "".join(
        rng.choice(
            string.digits
        )
        for _ in range(length)
    )


def generate_alnum_token(
    rng: random.Random,
    min_length: int = 2,
    max_length: int = 10,
) -> str:
    """
    Generate a mixed letter/digit token.

    At least one letter and one digit
    are always included.

    Examples:
        A7
        m92K
        8Qr1x
    """

    length = rng.randint(
        max(2, min_length),
        max_length,
    )

    letters = (
        string.ascii_uppercase
        + string.ascii_lowercase
    )

    characters = [
        rng.choice(letters),
        rng.choice(string.digits),
    ]

    for _ in range(
        length - 2
    ):
        characters.append(
            rng.choice(
                letters
                + string.digits
            )
        )

    rng.shuffle(
        characters
    )

    return "".join(
        characters
    )


def generate_random_case_token(
    rng: random.Random,
    min_length: int = 2,
    max_length: int = 8,
) -> str:
    """
    Generate arbitrary uppercase/lowercase text.

    This increases exposure to letters that may
    occur rarely in the fixed WORDS vocabulary.

    Examples:
        xQ
        AbCd
        pZtKm
    """

    length = rng.randint(
        min_length,
        max_length,
    )

    letters = (
        string.ascii_uppercase
        + string.ascii_lowercase
    )

    return "".join(
        rng.choice(
            letters
        )
        for _ in range(length)
    )


def generate_random_text(
    rng: random.Random,
) -> str:
    """
    Generate balanced OCR training text.

    Distribution:

        55%
            Word-based phrases.
            Most samples also include digits.

        20%
            Digit-heavy samples.

        15%
            Mixed alphanumeric tokens.

        10%
            Arbitrary uppercase/lowercase tokens.

    The goal is visual character recognition,
    not natural-language correctness.
    """

    mode = rng.random()

    # --------------------------------------------------
    # 55%: word-based phrases
    # --------------------------------------------------

    if mode < 0.55:
        word_count = rng.randint(
            1,
            4,
        )

        tokens = [
            rng.choice(WORDS)
            for _ in range(
                word_count
            )
        ]

        # Frequently include digits.
        if rng.random() < 0.75:
            number = generate_digit_token(
                rng,
                min_length=1,
                max_length=6,
            )

            insert_position = rng.randint(
                0,
                len(tokens),
            )

            tokens.insert(
                insert_position,
                number,
            )

        return " ".join(
            tokens
        )

    # --------------------------------------------------
    # 20%: digit-heavy samples
    # --------------------------------------------------

    if mode < 0.75:
        token_count = rng.randint(
            1,
            3,
        )

        return " ".join(
            generate_digit_token(
                rng,
                min_length=1,
                max_length=8,
            )
            for _ in range(
                token_count
            )
        )

    # --------------------------------------------------
    # 15%: mixed alphanumeric samples
    # --------------------------------------------------

    if mode < 0.90:
        token_count = rng.randint(
            1,
            3,
        )

        return " ".join(
            generate_alnum_token(
                rng,
                min_length=2,
                max_length=10,
            )
            for _ in range(
                token_count
            )
        )

    # --------------------------------------------------
    # 10%: arbitrary upper/lowercase samples
    # --------------------------------------------------

    token_count = rng.randint(
        1,
        3,
    )

    return " ".join(
        generate_random_case_token(
            rng,
            min_length=2,
            max_length=8,
        )
        for _ in range(
            token_count
        )
    )


# --------------------------------------------------
# Synthetic OCR dataset
# --------------------------------------------------

class SyntheticSentenceDataset(Dataset):
    """
    Generate synthetic handwritten sentence images
    by horizontally composing EMNIST ByClass characters.

    Supported characters:
        - digits: 0-9
        - uppercase: A-Z
        - lowercase: a-z
        - space

    Default mode:
        Balanced random sentence generation.

    If 'sentences' is explicitly provided,
    those sentences are used instead.
    """

    def __init__(
        self,
        root: str | Path = "data/raw",
        size: int = 1000,
        seed: int = 42,
        sentences: Sequence[str] | None = None,
        image_height: int = 64,
        emnist_train: bool = True,
        emnist_partition: str = "all",
        emnist_partition_seed: int = 12345,
    ) -> None:

        self.root = Path(root)

        self.size = int(
            size
        )

        self.seed = int(
            seed
        )

        self.image_height = int(
            image_height
        )

        # --------------------------------------------------
        # Optional fixed/manual sentence mode
        # --------------------------------------------------

        if sentences is None:
            self.sentences: list[str] | None = None

        else:
            self.sentences = list(
                sentences
            )

            if not self.sentences:
                raise ValueError(
                    "At least one sentence is required "
                    "when 'sentences' is provided."
                )

        # --------------------------------------------------
        # EMNIST character source
        # --------------------------------------------------

        self.chars = EMNISTByClass(
            root=self.root,
            train=emnist_train,
            download=False,
            partition=emnist_partition,
            partition_seed=emnist_partition_seed,
        )

        supported_chars = set(
            self.chars.available_chars()
        )

        # --------------------------------------------------
        # Validate supported characters
        # --------------------------------------------------

        if self.sentences is None:

            # Balanced generator may create any
            # ASCII letter or digit.
            required_chars = set(
                string.digits
                + string.ascii_uppercase
                + string.ascii_lowercase
            )

        else:
            required_chars = set(
                "".join(
                    self.sentences
                )
            )

            required_chars.discard(
                " "
            )

        unsupported = sorted(
            required_chars
            - supported_chars
        )

        if unsupported:
            raise ValueError(
                "Unsupported characters found: "
                f"{unsupported}"
            )

    def __len__(self) -> int:
        return self.size

    # --------------------------------------------------
    # Space rendering
    # --------------------------------------------------

    def _create_space(
        self,
        rng: random.Random,
    ) -> Image.Image:
        """
        Create a blank region representing
        a word space.
        """

        width = rng.randint(
            12,
            20,
        )

        return Image.new(
            "L",
            (
                width,
                56,
            ),
            color=0,
        )

    # --------------------------------------------------
    # Character rendering
    # --------------------------------------------------

    def _create_character(
        self,
        char: str,
        rng: random.Random,
    ) -> Image.Image:
        """
        Select and augment one handwritten
        EMNIST character.
        """

        sample_count = (
            self.chars.sample_count(
                char
            )
        )

        if sample_count <= 0:
            raise RuntimeError(
                f"No EMNIST samples available "
                f"for character {char!r}."
            )

        sample_index = rng.randrange(
            sample_count
        )

        image = self.chars.get(
            char,
            sample_index,
        )

        # --------------------------------------------------
        # Random character scale
        # --------------------------------------------------

        scale = rng.uniform(
            1.65,
            2.05,
        )

        width = max(
            1,
            int(
                image.width
                * scale
            ),
        )

        height = max(
            1,
            int(
                image.height
                * scale
            ),
        )

        image = image.resize(
            (
                width,
                height,
            ),
            Image.Resampling.BILINEAR,
        )

        # --------------------------------------------------
        # Small random rotation
        # --------------------------------------------------

        angle = rng.uniform(
            -4.0,
            4.0,
        )

        image = image.rotate(
            angle,
            resample=Image.Resampling.BILINEAR,
            expand=True,
            fillcolor=0,
        )

        return image

    # --------------------------------------------------
    # Sentence rendering
    # --------------------------------------------------

    def _render(
        self,
        text: str,
        rng: random.Random,
    ) -> Image.Image:
        """
        Render a complete one-line
        handwritten sentence.
        """

        pieces: list[
            Image.Image
        ] = []

        for char in text:

            if char == " ":
                piece = (
                    self._create_space(
                        rng
                    )
                )

            else:
                piece = (
                    self._create_character(
                        char,
                        rng,
                    )
                )

            pieces.append(
                piece
            )

        if not pieces:
            raise ValueError(
                "Cannot render an empty sentence."
            )

        # --------------------------------------------------
        # Character gaps
        # --------------------------------------------------

        gaps = [
            rng.randint(
                1,
                4,
            )
            for _ in range(
                max(
                    0,
                    len(pieces) - 1,
                )
            )
        ]

        margin_x = 8
        margin_y = 8

        content_width = (
            sum(
                piece.width
                for piece in pieces
            )
            + sum(gaps)
        )

        max_piece_height = max(
            piece.height
            for piece in pieces
        )

        canvas_width = (
            content_width
            + margin_x * 2
        )

        canvas_height = (
            max_piece_height
            + margin_y * 2
            + 8
        )

        # EMNIST characters are currently represented
        # as bright strokes on a dark background.
        # Compose using the same convention and then
        # invert the completed line.
        canvas = Image.new(
            "L",
            (
                canvas_width,
                canvas_height,
            ),
            color=0,
        )

        x = margin_x

        for index, piece in enumerate(
            pieces
        ):

            # --------------------------------------------------
            # Vertical jitter
            # --------------------------------------------------

            vertical_jitter = rng.randint(
                -3,
                3,
            )

            y = (
                canvas_height
                - piece.height
            ) // 2

            y += vertical_jitter

            y = max(
                0,
                min(
                    y,
                    (
                        canvas_height
                        - piece.height
                    ),
                ),
            )

            piece = ImageOps.autocontrast(
                piece
            )

            canvas.paste(
                piece,
                (
                    x,
                    y,
                ),
            )

            x += piece.width

            if index < len(gaps):
                x += gaps[
                    index
                ]

        # --------------------------------------------------
        # Convert to conventional OCR appearance
        # black handwriting / white background
        # --------------------------------------------------

        canvas = ImageOps.invert(
            canvas
        )

        # --------------------------------------------------
        # Small blur variation
        # --------------------------------------------------

        blur_radius = rng.uniform(
            0.0,
            0.25,
        )

        if blur_radius > 0:
            canvas = canvas.filter(
                ImageFilter.GaussianBlur(
                    radius=blur_radius
                )
            )

        # --------------------------------------------------
        # Normalize height while preserving aspect ratio
        # --------------------------------------------------

        resize_scale = (
            self.image_height
            / canvas.height
        )

        new_width = max(
            1,
            round(
                canvas.width
                * resize_scale
            ),
        )

        canvas = canvas.resize(
            (
                new_width,
                self.image_height,
            ),
            Image.Resampling.LANCZOS,
        )

        return canvas

    # --------------------------------------------------
    # Dataset item
    # --------------------------------------------------

    def __getitem__(
        self,
        index: int,
    ) -> tuple[
        Image.Image,
        str,
    ]:

        if (
            index < 0
            or index >= self.size
        ):
            raise IndexError(
                f"Dataset index out of range: "
                f"{index}"
            )

        # seed + index keeps every generated
        # sample deterministic and reproducible.
        rng = random.Random(
            self.seed
            + index
        )

        # --------------------------------------------------
        # Text selection
        # --------------------------------------------------

        if self.sentences is None:

            # Default:
            # balanced random OCR text.
            text = generate_random_text(
                rng
            )

        else:

            # Optional manual sentence mode.
            text = self.sentences[
                index
                % len(self.sentences)
            ]

        image = self._render(
            text=text,
            rng=rng,
        )

        return (
            image,
            text,
        )


# --------------------------------------------------
# Sample image export
# --------------------------------------------------

def save_samples(
    dataset: SyntheticSentenceDataset,
    output_dir: str | Path,
    count: int = 12,
) -> None:
    """
    Save generated samples for
    manual visual inspection.
    """

    output = Path(
        output_dir
    )

    output.mkdir(
        parents=True,
        exist_ok=True,
    )

    count = min(
        count,
        len(dataset),
    )

    for index in range(
        count
    ):
        image, text = dataset[
            index
        ]

        safe_text = (
            text
            .replace(
                " ",
                "_",
            )
        )

        # Avoid extremely long Windows filenames.
        safe_text = safe_text[
            :80
        ]

        filename = (
            f"{index:03d}_"
            f"{safe_text}.png"
        )

        image.save(
            output
            / filename
        )


# --------------------------------------------------
# Manual test
# --------------------------------------------------

if __name__ == "__main__":

    dataset = SyntheticSentenceDataset(
        root="data/raw",
        size=100,
        seed=42,
        image_height=64,
        emnist_train=True,
        emnist_partition="all",
    )

    save_samples(
        dataset=dataset,
        output_dir=(
            "data/synthetic_samples"
        ),
        count=20,
    )

    print(
        "Synthetic sentence samples "
        "saved to:"
    )

    print(
        Path(
            "data/synthetic_samples"
        ).resolve()
    )

    print()
    print(
        "Example generated texts:"
    )

    for index in range(10):
        _, text = dataset[
            index
        ]

        print(
            f"{index:02d}: "
            f"{text}"
        )
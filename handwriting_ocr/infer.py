from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageOps

from crnn import CRNN
from tokenizer import OCRTokenizer


DEFAULT_CHECKPOINT = Path(
    "checkpoints/crnn_balanced_ft_best.pt"
)

DEFAULT_OUTPUT_DIR = Path(
    "reports/inference"
)

IMAGE_HEIGHT = 64


def border_mean(image: Image.Image) -> float:
    """
    Estimate background brightness using the outer border.

    Training images use dark handwriting on a light background.
    If the border is dark, the image is probably inverted.
    """

    array = np.asarray(
        image,
        dtype=np.float32,
    )

    if array.ndim != 2:
        raise ValueError(
            "Expected a grayscale image."
        )

    top = array[0, :]
    bottom = array[-1, :]
    left = array[:, 0]
    right = array[:, -1]

    border = np.concatenate(
        [
            top,
            bottom,
            left,
            right,
        ]
    )

    return float(
        border.mean()
    )


def preprocess_image(
    image_path: Path,
    crop_box: tuple[int, int, int, int] | None = None,
) -> tuple[
    torch.Tensor,
    Image.Image,
    tuple[int, int],
]:
    """
    Prepare one cropped handwriting line for the CRNN.

    Pipeline:
        EXIF orientation
        -> optional crop
        -> grayscale
        -> polarity correction
        -> autocontrast
        -> resize to height 64
        -> [0, 1] tensor
    """

    if not image_path.exists():
        raise FileNotFoundError(
            f"Input image not found: {image_path}"
        )

    image = Image.open(
        image_path
    )

    image = ImageOps.exif_transpose(
        image
    )

    original_size = (
        image.width,
        image.height,
    )

    # --------------------------------------------------
    # Optional manual crop
    # --------------------------------------------------

    if crop_box is not None:
        left, top, right, bottom = (
            crop_box
        )

        if (
            left < 0
            or top < 0
            or right > image.width
            or bottom > image.height
        ):
            raise ValueError(
                "Crop box exceeds image dimensions.\n"
                f"Image size : {image.width}x{image.height}\n"
                f"Crop box  : {crop_box}"
            )

        if (
            right <= left
            or bottom <= top
        ):
            raise ValueError(
                f"Invalid crop box: {crop_box}"
            )

        image = image.crop(
            crop_box
        )

    crop_size = (
        image.width,
        image.height,
    )

    # --------------------------------------------------
    # Grayscale
    # --------------------------------------------------

    image = image.convert(
        "L"
    )

    # --------------------------------------------------
    # Polarity correction
    # --------------------------------------------------

    mean_border = border_mean(
        image
    )

    if mean_border < 127.5:
        image = ImageOps.invert(
            image
        )

    # --------------------------------------------------
    # Contrast normalization
    # --------------------------------------------------

    image = ImageOps.autocontrast(
        image
    )

    if (
        image.width <= 0
        or image.height <= 0
    ):
        raise RuntimeError(
            "Invalid image dimensions."
        )

    # --------------------------------------------------
    # Resize while preserving aspect ratio
    # --------------------------------------------------

    scale = (
        IMAGE_HEIGHT
        / image.height
    )

    new_width = max(
        1,
        round(
            image.width
            * scale
        ),
    )

    image = image.resize(
        (
            new_width,
            IMAGE_HEIGHT,
        ),
        Image.Resampling.LANCZOS,
    )

    # --------------------------------------------------
    # PIL -> Tensor
    #
    # [H, W]
    # ->
    # [1, 1, H, W]
    # --------------------------------------------------

    array = np.asarray(
        image,
        dtype=np.float32,
    )

    array /= 255.0

    tensor = torch.from_numpy(
        array
    )

    tensor = (
        tensor
        .unsqueeze(0)
        .unsqueeze(0)
    )

    return (
        tensor,
        image,
        crop_size,
    )


def load_model(
    checkpoint_path: Path,
    device: torch.device,
) -> tuple[
    CRNN,
    OCRTokenizer,
    dict,
]:
    """
    Load the English + digit CRNN checkpoint.
    """

    if not checkpoint_path.exists():
        raise FileNotFoundError(
            "Checkpoint not found: "
            f"{checkpoint_path.resolve()}"
        )

    checkpoint = torch.load(
        checkpoint_path,
        map_location=device,
        weights_only=False,
    )

    tokenizer = OCRTokenizer()

    checkpoint_vocab_size = int(
        checkpoint.get(
            "vocab_size",
            len(tokenizer.tokens),
        )
    )

    if (
        checkpoint_vocab_size
        != len(tokenizer.tokens)
    ):
        raise RuntimeError(
            "Vocabulary mismatch.\n"
            f"Checkpoint vocab : {checkpoint_vocab_size}\n"
            f"Tokenizer vocab  : {len(tokenizer.tokens)}"
        )

    checkpoint_blank_id = int(
        checkpoint.get(
            "blank_id",
            tokenizer.blank_id,
        )
    )

    if (
        checkpoint_blank_id
        != tokenizer.blank_id
    ):
        raise RuntimeError(
            "CTC blank ID mismatch.\n"
            f"Checkpoint blank : {checkpoint_blank_id}\n"
            f"Tokenizer blank  : {tokenizer.blank_id}"
        )

    config = checkpoint.get(
        "config",
        {},
    )

    hidden_size = int(
        config.get(
            "hidden_size",
            256,
        )
    )

    num_lstm_layers = int(
        config.get(
            "num_lstm_layers",
            2,
        )
    )

    model = CRNN(
        num_classes=(
            checkpoint_vocab_size
        ),
        hidden_size=hidden_size,
        num_lstm_layers=(
            num_lstm_layers
        ),
    ).to(
        device
    )

    model.load_state_dict(
        checkpoint[
            "model_state_dict"
        ]
    )

    model.eval()

    return (
        model,
        tokenizer,
        checkpoint,
    )


@torch.no_grad()
def recognize(
    model: CRNN,
    tokenizer: OCRTokenizer,
    image_tensor: torch.Tensor,
    device: torch.device,
) -> tuple[
    str,
    int,
    list[int],
]:
    """
    Run CRNN + greedy CTC decoding.
    """

    image_tensor = (
        image_tensor.to(
            device
        )
    )

    logits = model(
        image_tensor
    )

    if logits.ndim != 3:
        raise RuntimeError(
            "Unexpected CRNN output shape: "
            f"{tuple(logits.shape)}"
        )

    input_width = int(
        image_tensor.shape[-1]
    )

    width_tensor = torch.tensor(
        [
            input_width
        ],
        dtype=torch.long,
    )

    output_lengths = (
        model.output_lengths(
            width_tensor
        )
    )

    output_length = int(
        output_lengths[
            0
        ].item()
    )

    # Expected CRNN layout:
    # [T, B, C]
    predictions = (
        logits[
            :output_length,
            0,
            :
        ]
        .argmax(
            dim=1
        )
        .detach()
        .cpu()
        .tolist()
    )

    text = tokenizer.decode_ctc(
        predictions
    )

    return (
        text,
        output_length,
        predictions,
    )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "English + digit handwritten "
            "sentence OCR inference."
        )
    )

    parser.add_argument(
        "image",
        type=Path,
        help=(
            "Input handwriting image "
            "(JPG/PNG/etc.)."
        ),
    )

    parser.add_argument(
        "--checkpoint",
        type=Path,
        default=DEFAULT_CHECKPOINT,
        help=(
            "CRNN checkpoint path."
        ),
    )

    parser.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_OUTPUT_DIR,
        help=(
            "Directory for preprocessing output."
        ),
    )

    parser.add_argument(
        "--crop",
        nargs=4,
        type=int,
        metavar=(
            "LEFT",
            "TOP",
            "RIGHT",
            "BOTTOM",
        ),
        default=None,
        help=(
            "Optional crop rectangle. "
            "Example: "
            "--crop 100 300 1200 500"
        ),
    )

    return parser.parse_args()


def main() -> None:
    args = parse_args()

    device = torch.device(
        "cuda"
        if torch.cuda.is_available()
        else "cpu"
    )

    crop_box = (
        tuple(args.crop)
        if args.crop is not None
        else None
    )

    print("=" * 70)
    print(
        "English + Digit Handwritten OCR"
    )
    print("=" * 70)

    print(
        f"Device     : {device}"
    )

    print(
        f"Input      : "
        f"{args.image.resolve()}"
    )

    print(
        f"Checkpoint : "
        f"{args.checkpoint.resolve()}"
    )

    if crop_box is None:
        print(
            "Crop box   : NONE"
        )
    else:
        print(
            f"Crop box   : {crop_box}"
        )

    (
        image_tensor,
        preview,
        crop_size,
    ) = preprocess_image(
        image_path=args.image,
        crop_box=crop_box,
    )

    print(
        f"Crop size  : "
        f"{crop_size[0]}x"
        f"{crop_size[1]}"
    )

    print(
        f"Model input: "
        f"{preview.width}x"
        f"{preview.height}"
    )

    if preview.width < 80:
        print(
            "Warning     : "
            "The normalized image is very narrow."
        )

    model, tokenizer, checkpoint = (
        load_model(
            checkpoint_path=(
                args.checkpoint
            ),
            device=device,
        )
    )

    (
        text,
        output_length,
        predictions,
    ) = recognize(
        model=model,
        tokenizer=tokenizer,
        image_tensor=image_tensor,
        device=device,
    )

    args.output_dir.mkdir(
        parents=True,
        exist_ok=True,
    )

    preview_path = (
        args.output_dir
        / "last_preprocessed.png"
    )

    preview.save(
        preview_path
    )

    print()
    print("=" * 70)
    print(
        "OCR RESULT"
    )
    print("=" * 70)

    print(
        f"Checkpoint epoch : "
        f"{checkpoint.get('epoch', 'unknown')}"
    )

    print(
        f"CTC timesteps    : "
        f"{output_length}"
    )

    print(
        f"Text             : "
        f"{text!r}"
    )

    print()
    print(
        "Preprocessed image:"
    )

    print(
        preview_path.resolve()
    )


if __name__ == "__main__":
    main()
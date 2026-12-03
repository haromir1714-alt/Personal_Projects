from __future__ import annotations

from pathlib import Path

import torch
from jiwer import wer
from torch.utils.data import DataLoader
from tqdm import tqdm

from crnn import CRNN
from ocr_dataset import (
    OCRDataset,
    create_collate_fn,
)
from tokenizer import OCRTokenizer


CHECKPOINT_PATH = Path(
    "checkpoints/crnn_balanced_best.pt"
)

TEST_DIR = Path(
    "data/synthetic/test"
)

BATCH_SIZE = 8

SHOW_SAMPLES = 20


def get_device() -> torch.device:
    if torch.cuda.is_available():
        return torch.device("cuda")

    return torch.device("cpu")


def greedy_decode(
    logits: torch.Tensor,
    tokenizer: OCRTokenizer,
    input_lengths: torch.Tensor,
) -> list[str]:
    """
    Greedy CTC decoding.

    Args:
        logits:
            [T, B, C]

        input_lengths:
            valid CTC sequence length
            for every sample

    Returns:
        decoded strings
    """

    predictions = torch.argmax(
        logits,
        dim=2,
    )

    # [T, B] -> [B, T]
    predictions = predictions.permute(
        1,
        0,
    )

    results: list[str] = []

    for batch_index in range(
        predictions.shape[0]
    ):
        valid_length = int(
            input_lengths[
                batch_index
            ].item()
        )

        token_ids = (
            predictions[
                batch_index,
                :valid_length,
            ]
            .detach()
            .cpu()
            .tolist()
        )

        text = tokenizer.decode_ctc(
            token_ids
        )

        results.append(text)

    return results


def levenshtein_distance(
    reference: str,
    hypothesis: str,
) -> int:
    """
    Character-level Levenshtein distance.
    """

    previous_row = list(
        range(
            len(hypothesis) + 1
        )
    )

    for reference_index, reference_char in enumerate(
        reference,
        start=1,
    ):
        current_row = [
            reference_index
        ]

        for hypothesis_index, hypothesis_char in enumerate(
            hypothesis,
            start=1,
        ):
            insertion = (
                current_row[
                    hypothesis_index - 1
                ]
                + 1
            )

            deletion = (
                previous_row[
                    hypothesis_index
                ]
                + 1
            )

            substitution = (
                previous_row[
                    hypothesis_index - 1
                ]
                + (
                    reference_char
                    != hypothesis_char
                )
            )

            current_row.append(
                min(
                    insertion,
                    deletion,
                    substitution,
                )
            )

        previous_row = current_row

    return previous_row[-1]


def main() -> None:
    device = get_device()

    print("=" * 60)
    print("CRNN test evaluation")
    print("=" * 60)

    print(
        f"Device: {device}"
    )

    print(
        f"Checkpoint: {CHECKPOINT_PATH.resolve()}"
    )

    if not CHECKPOINT_PATH.exists():
        raise FileNotFoundError(
            f"Checkpoint not found: "
            f"{CHECKPOINT_PATH}"
        )

    # --------------------------------------------------
    # Tokenizer
    # --------------------------------------------------

    tokenizer = OCRTokenizer()

    # --------------------------------------------------
    # Dataset
    # --------------------------------------------------

    dataset = OCRDataset(
        split_dir=TEST_DIR,
        tokenizer=tokenizer,
    )

    loader = DataLoader(
        dataset,
        batch_size=BATCH_SIZE,
        shuffle=False,
        num_workers=0,
        collate_fn=create_collate_fn(
            tokenizer
        ),
    )

    print(
        f"Test samples: {len(dataset):,}"
    )

    # --------------------------------------------------
    # Checkpoint
    # --------------------------------------------------

    checkpoint = torch.load(
        CHECKPOINT_PATH,
        map_location=device,
        weights_only=False,
    )

    print(
        f"Checkpoint epoch: "
        f"{checkpoint.get('epoch')}"
    )

    print(
        f"Checkpoint validation loss: "
        f"{checkpoint.get('val_loss')}"
    )

    config = checkpoint.get(
        "config",
        {}
    )

    hidden_size = config.get(
        "hidden_size",
        256,
    )

    num_lstm_layers = config.get(
        "num_lstm_layers",
        2,
    )

    checkpoint_vocab_size = checkpoint.get(
        "vocab_size"
    )

    if (
        checkpoint_vocab_size is not None
        and checkpoint_vocab_size
        != len(tokenizer)
    ):
        raise RuntimeError(
            "Checkpoint vocabulary size "
            "does not match tokenizer."
        )

    # --------------------------------------------------
    # Model
    # --------------------------------------------------

    model = CRNN(
        num_classes=len(tokenizer),
        hidden_size=hidden_size,
        num_lstm_layers=num_lstm_layers,
    )

    model.load_state_dict(
        checkpoint["model_state_dict"]
    )

    model = model.to(
        device
    )

    model.eval()

    # --------------------------------------------------
    # Evaluation
    # --------------------------------------------------

    references: list[str] = []
    hypotheses: list[str] = []

    total_edit_distance = 0
    total_characters = 0

    exact_matches = 0

    with torch.no_grad():

        progress = tqdm(
            loader,
            desc="Testing",
        )

        for batch in progress:
            images = batch[
                "images"
            ].to(device)

            widths = batch[
                "widths"
            ]

            logits = model(
                images
            )

            input_lengths = model.output_lengths(
                widths
            )

            predictions = greedy_decode(
                logits=logits,
                tokenizer=tokenizer,
                input_lengths=input_lengths,
            )

            batch_references = batch[
                "texts"
            ]

            for reference, prediction in zip(
                batch_references,
                predictions,
            ):
                references.append(
                    reference
                )

                hypotheses.append(
                    prediction
                )

                distance = levenshtein_distance(
                    reference,
                    prediction,
                )

                total_edit_distance += (
                    distance
                )

                total_characters += len(
                    reference
                )

                if reference == prediction:
                    exact_matches += 1

    # --------------------------------------------------
    # Metrics
    # --------------------------------------------------

    cer = (
        total_edit_distance
        / total_characters
        if total_characters
        else 0.0
    )

    word_error_rate = wer(
        references,
        hypotheses,
    )

    sentence_accuracy = (
        exact_matches
        / len(references)
        if references
        else 0.0
    )

    # --------------------------------------------------
    # Example predictions
    # --------------------------------------------------

    print()
    print("=" * 60)
    print("Sample predictions")
    print("=" * 60)

    sample_count = min(
        SHOW_SAMPLES,
        len(references),
    )

    for index in range(
        sample_count
    ):
        reference = references[
            index
        ]

        prediction = hypotheses[
            index
        ]

        marker = (
            "OK"
            if reference == prediction
            else "ERR"
        )

        print()
        print(
            f"[{index + 1:03d}] "
            f"{marker}"
        )

        print(
            f"GT   : {reference!r}"
        )

        print(
            f"PRED : {prediction!r}"
        )

    # --------------------------------------------------
    # Summary
    # --------------------------------------------------

    print()
    print("=" * 60)
    print("TEST RESULTS")
    print("=" * 60)

    print(
        f"Samples: "
        f"{len(references):,}"
    )

    print(
        f"Reference characters: "
        f"{total_characters:,}"
    )

    print(
        f"Character errors: "
        f"{total_edit_distance:,}"
    )

    print(
        f"CER: "
        f"{cer:.4f} "
        f"({cer * 100:.2f}%)"
    )

    print(
        f"WER: "
        f"{word_error_rate:.4f} "
        f"({word_error_rate * 100:.2f}%)"
    )

    print(
        f"Exact sentence matches: "
        f"{exact_matches:,}/"
        f"{len(references):,}"
    )

    print(
        f"Sentence accuracy: "
        f"{sentence_accuracy * 100:.2f}%"
    )


if __name__ == "__main__":
    main()
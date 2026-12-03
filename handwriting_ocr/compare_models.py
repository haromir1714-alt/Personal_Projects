from __future__ import annotations

import csv
import string
from collections import Counter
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


# --------------------------------------------------
# Configuration
# --------------------------------------------------

MODELS = {
    "strict": Path(
        "checkpoints/crnn_strict_best.pt"
    ),

    "balanced": Path(
        "checkpoints/crnn_balanced_best.pt"
    ),

    "balanced_ft": Path(
        "checkpoints/crnn_balanced_ft_best.pt"
    ),
}

TEST_SETS = {
    "strict_word": Path(
        "data/synthetic/test"
    ),
    "balanced_stress": Path(
        "data/synthetic/test_balanced"
    ),
}

REPORT_DIR = Path(
    "reports/model_comparison"
)

REPORT_PATH = (
    REPORT_DIR
    / "comparison.csv"
)

BATCH_SIZE = 8


# --------------------------------------------------
# Device
# --------------------------------------------------

def get_device() -> torch.device:
    if torch.cuda.is_available():
        return torch.device("cuda")

    return torch.device("cpu")


# --------------------------------------------------
# CTC decoding
# --------------------------------------------------

def greedy_decode(
    logits: torch.Tensor,
    tokenizer: OCRTokenizer,
    input_lengths: torch.Tensor,
) -> list[str]:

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

        results.append(
            tokenizer.decode_ctc(
                token_ids
            )
        )

    return results


# --------------------------------------------------
# Levenshtein alignment
# --------------------------------------------------

def align_strings(
    reference: str,
    hypothesis: str,
) -> list[
    tuple[str, str, str]
]:
    """
    Returns:
        ("equal", ref, hyp)
        ("sub", ref, hyp)
        ("del", ref, "")
        ("ins", "", hyp)
    """

    rows = len(reference) + 1
    cols = len(hypothesis) + 1

    dp = [
        [0] * cols
        for _ in range(rows)
    ]

    back = [
        [None] * cols
        for _ in range(rows)
    ]

    for i in range(
        1,
        rows,
    ):
        dp[i][0] = i
        back[i][0] = "del"

    for j in range(
        1,
        cols,
    ):
        dp[0][j] = j
        back[0][j] = "ins"

    for i in range(
        1,
        rows,
    ):
        for j in range(
            1,
            cols,
        ):
            ref_char = reference[
                i - 1
            ]

            hyp_char = hypothesis[
                j - 1
            ]

            diagonal_cost = (
                dp[i - 1][j - 1]
                + (
                    0
                    if ref_char == hyp_char
                    else 1
                )
            )

            deletion_cost = (
                dp[i - 1][j]
                + 1
            )

            insertion_cost = (
                dp[i][j - 1]
                + 1
            )

            best_cost = min(
                diagonal_cost,
                deletion_cost,
                insertion_cost,
            )

            dp[i][j] = best_cost

            # Prefer diagonal on ties.
            if best_cost == diagonal_cost:
                if ref_char == hyp_char:
                    back[i][j] = "equal"
                else:
                    back[i][j] = "sub"

            elif best_cost == deletion_cost:
                back[i][j] = "del"

            else:
                back[i][j] = "ins"

    operations: list[
        tuple[str, str, str]
    ] = []

    i = len(reference)
    j = len(hypothesis)

    while i > 0 or j > 0:
        operation = back[i][j]

        if operation == "equal":
            operations.append(
                (
                    "equal",
                    reference[i - 1],
                    hypothesis[j - 1],
                )
            )

            i -= 1
            j -= 1

        elif operation == "sub":
            operations.append(
                (
                    "sub",
                    reference[i - 1],
                    hypothesis[j - 1],
                )
            )

            i -= 1
            j -= 1

        elif operation == "del":
            operations.append(
                (
                    "del",
                    reference[i - 1],
                    "",
                )
            )

            i -= 1

        elif operation == "ins":
            operations.append(
                (
                    "ins",
                    "",
                    hypothesis[j - 1],
                )
            )

            j -= 1

        else:
            raise RuntimeError(
                "Invalid alignment state."
            )

    operations.reverse()

    return operations


# --------------------------------------------------
# Character category
# --------------------------------------------------

def char_category(
    char: str,
) -> str:

    if char == " ":
        return "space"

    if char in string.digits:
        return "digit"

    if char in string.ascii_uppercase:
        return "uppercase"

    if char in string.ascii_lowercase:
        return "lowercase"

    return "other"


# --------------------------------------------------
# Model loading
# --------------------------------------------------

def load_model(
    checkpoint_path: Path,
    tokenizer: OCRTokenizer,
    device: torch.device,
) -> tuple[CRNN, dict]:

    if not checkpoint_path.exists():
        raise FileNotFoundError(
            f"Checkpoint not found: "
            f"{checkpoint_path}"
        )

    checkpoint = torch.load(
        checkpoint_path,
        map_location=device,
        weights_only=False,
    )

    config = checkpoint.get(
        "config",
        {},
    )

    vocab_size = checkpoint.get(
        "vocab_size"
    )

    if (
        vocab_size is not None
        and vocab_size != len(tokenizer)
    ):
        raise RuntimeError(
            "Checkpoint vocabulary size "
            "does not match tokenizer."
        )

    model = CRNN(
        num_classes=len(tokenizer),
        hidden_size=config.get(
            "hidden_size",
            256,
        ),
        num_lstm_layers=config.get(
            "num_lstm_layers",
            2,
        ),
    )

    model.load_state_dict(
        checkpoint[
            "model_state_dict"
        ]
    )

    model = model.to(
        device
    )

    model.eval()

    return model, checkpoint


# --------------------------------------------------
# Evaluation
# --------------------------------------------------

def evaluate(
    model: CRNN,
    dataset_dir: Path,
    tokenizer: OCRTokenizer,
    device: torch.device,
    description: str,
) -> dict[str, object]:

    dataset = OCRDataset(
        split_dir=dataset_dir,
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

    references: list[str] = []
    hypotheses: list[str] = []

    category_reference_counts: Counter[
        str
    ] = Counter()

    category_errors: Counter[
        str
    ] = Counter()

    substitutions = 0
    deletions = 0
    insertions = 0

    total_errors = 0
    total_reference_chars = 0

    exact_matches = 0

    with torch.no_grad():

        progress = tqdm(
            loader,
            desc=description,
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

            input_lengths = (
                model.output_lengths(
                    widths
                )
            )

            predictions = greedy_decode(
                logits=logits,
                tokenizer=tokenizer,
                input_lengths=input_lengths,
            )

            for reference, prediction in zip(
                batch["texts"],
                predictions,
            ):
                references.append(
                    reference
                )

                hypotheses.append(
                    prediction
                )

                total_reference_chars += len(
                    reference
                )

                if reference == prediction:
                    exact_matches += 1

                for char in reference:
                    category_reference_counts[
                        char_category(char)
                    ] += 1

                operations = align_strings(
                    reference,
                    prediction,
                )

                for (
                    operation,
                    ref_char,
                    hyp_char,
                ) in operations:

                    if operation == "equal":
                        continue

                    total_errors += 1

                    if operation == "sub":
                        substitutions += 1

                        category_errors[
                            char_category(
                                ref_char
                            )
                        ] += 1

                    elif operation == "del":
                        deletions += 1

                        category_errors[
                            char_category(
                                ref_char
                            )
                        ] += 1

                    elif operation == "ins":
                        insertions += 1

    cer = (
        total_errors
        / total_reference_chars
        if total_reference_chars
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

    def category_rate(
        category: str,
    ) -> float:

        count = (
            category_reference_counts[
                category
            ]
        )

        if count == 0:
            return 0.0

        return (
            category_errors[
                category
            ]
            / count
        )

    return {
        "samples":
            len(references),

        "characters":
            total_reference_chars,

        "character_errors":
            total_errors,

        "cer":
            cer,

        "wer":
            word_error_rate,

        "exact_matches":
            exact_matches,

        "sentence_accuracy":
            sentence_accuracy,

        "digit_error_rate":
            category_rate(
                "digit"
            ),

        "uppercase_error_rate":
            category_rate(
                "uppercase"
            ),

        "lowercase_error_rate":
            category_rate(
                "lowercase"
            ),

        "space_error_rate":
            category_rate(
                "space"
            ),

        "substitutions":
            substitutions,

        "deletions":
            deletions,

        "insertions":
            insertions,
    }


# --------------------------------------------------
# Console formatting
# --------------------------------------------------

def print_result(
    model_name: str,
    test_name: str,
    result: dict[str, object],
) -> None:

    print()
    print("=" * 60)

    print(
        f"{model_name} "
        f"on "
        f"{test_name}"
    )

    print("=" * 60)

    print(
        f"Samples            : "
        f"{result['samples']:,}"
    )

    print(
        f"CER                : "
        f"{result['cer'] * 100:.2f}%"
    )

    print(
        f"WER                : "
        f"{result['wer'] * 100:.2f}%"
    )

    print(
        f"Sentence accuracy  : "
        f"{result['sentence_accuracy'] * 100:.2f}%"
    )

    print(
        f"Digit error        : "
        f"{result['digit_error_rate'] * 100:.2f}%"
    )

    print(
        f"Uppercase error    : "
        f"{result['uppercase_error_rate'] * 100:.2f}%"
    )

    print(
        f"Lowercase error    : "
        f"{result['lowercase_error_rate'] * 100:.2f}%"
    )

    print(
        f"Space error        : "
        f"{result['space_error_rate'] * 100:.2f}%"
    )

    print(
        f"Sub / Del / Ins    : "
        f"{result['substitutions']} / "
        f"{result['deletions']} / "
        f"{result['insertions']}"
    )


# --------------------------------------------------
# Main
# --------------------------------------------------

def main() -> None:
    device = get_device()

    tokenizer = OCRTokenizer()

    REPORT_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    print("=" * 60)
    print("OCR model comparison")
    print("=" * 60)

    print(
        f"Device: {device}"
    )

    print()

    print("Models:")

    for name, path in MODELS.items():
        print(
            f"  {name:10s}: "
            f"{path.resolve()}"
        )

    print()

    print("Test sets:")

    for name, path in TEST_SETS.items():
        print(
            f"  {name:16s}: "
            f"{path.resolve()}"
        )

    results: list[
        dict[str, object]
    ] = []

    # --------------------------------------------------
    # Evaluate every model on every test set
    # --------------------------------------------------

    for model_name, checkpoint_path in (
        MODELS.items()
    ):
        print()
        print("=" * 60)
        print(
            f"Loading model: "
            f"{model_name}"
        )
        print("=" * 60)

        model, checkpoint = load_model(
            checkpoint_path=checkpoint_path,
            tokenizer=tokenizer,
            device=device,
        )

        print(
            f"Checkpoint epoch: "
            f"{checkpoint.get('epoch')}"
        )

        print(
            f"Validation loss: "
            f"{checkpoint.get('val_loss')}"
        )

        for test_name, test_dir in (
            TEST_SETS.items()
        ):
            result = evaluate(
                model=model,
                dataset_dir=test_dir,
                tokenizer=tokenizer,
                device=device,
                description=(
                    f"{model_name} -> "
                    f"{test_name}"
                ),
            )

            result[
                "model"
            ] = model_name

            result[
                "test_set"
            ] = test_name

            results.append(
                result
            )

            print_result(
                model_name=model_name,
                test_name=test_name,
                result=result,
            )

    # --------------------------------------------------
    # Compact comparison table
    # --------------------------------------------------

    print()
    print("=" * 100)
    print("COMPARISON SUMMARY")
    print("=" * 100)

    header = (
        f"{'Model':<10} "
        f"{'Test':<16} "
        f"{'CER':>8} "
        f"{'WER':>8} "
        f"{'Sentence':>10} "
        f"{'Digit':>8} "
        f"{'Upper':>8} "
        f"{'Lower':>8} "
        f"{'Space':>8}"
    )

    print(
        header
    )

    print(
        "-" * len(header)
    )

    for result in results:

        print(
            f"{result['model']:<10} "
            f"{result['test_set']:<16} "
            f"{result['cer'] * 100:7.2f}% "
            f"{result['wer'] * 100:7.2f}% "
            f"{result['sentence_accuracy'] * 100:9.2f}% "
            f"{result['digit_error_rate'] * 100:7.2f}% "
            f"{result['uppercase_error_rate'] * 100:7.2f}% "
            f"{result['lowercase_error_rate'] * 100:7.2f}% "
            f"{result['space_error_rate'] * 100:7.2f}%"
        )

    # --------------------------------------------------
    # Save CSV
    # --------------------------------------------------

    fieldnames = [
        "model",
        "test_set",
        "samples",
        "characters",
        "character_errors",
        "cer",
        "wer",
        "exact_matches",
        "sentence_accuracy",
        "digit_error_rate",
        "uppercase_error_rate",
        "lowercase_error_rate",
        "space_error_rate",
        "substitutions",
        "deletions",
        "insertions",
    ]

    with REPORT_PATH.open(
        "w",
        encoding="utf-8",
        newline="",
    ) as file:

        writer = csv.DictWriter(
            file,
            fieldnames=fieldnames,
        )

        writer.writeheader()

        for result in results:
            writer.writerow(
                {
                    field:
                        result[field]
                    for field
                    in fieldnames
                }
            )

    print()
    print("=" * 60)
    print("COMPARISON COMPLETE")
    print("=" * 60)

    print(
        f"Report: "
        f"{REPORT_PATH.resolve()}"
    )


if __name__ == "__main__":
    main()
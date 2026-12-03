from __future__ import annotations

import csv
import string
from collections import Counter, defaultdict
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

CHECKPOINT_PATH = Path(
    "checkpoints/crnn_balanced_best.pt"
)

TEST_DIR = Path(
    "data/synthetic/test"
)

REPORT_DIR = Path(
    "reports/error_analysis_balanced"
)

BATCH_SIZE = 8

TOP_CONFUSIONS = 30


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

        text = tokenizer.decode_ctc(
            token_ids
        )

        results.append(text)

    return results


# --------------------------------------------------
# Character alignment
# --------------------------------------------------

def align_strings(
    reference: str,
    hypothesis: str,
) -> list[tuple[str, str, str]]:
    """
    Levenshtein alignment.

    Returns operations:

        ("equal", ref_char, hyp_char)
        ("sub",   ref_char, hyp_char)
        ("del",   ref_char, "")
        ("ins",   "",       hyp_char)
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

    for i in range(1, rows):
        dp[i][0] = i
        back[i][0] = "del"

    for j in range(1, cols):
        dp[0][j] = j
        back[0][j] = "ins"

    for i in range(1, rows):
        for j in range(1, cols):

            ref_char = reference[i - 1]
            hyp_char = hypothesis[j - 1]

            if ref_char == hyp_char:
                substitution_cost = (
                    dp[i - 1][j - 1]
                )
            else:
                substitution_cost = (
                    dp[i - 1][j - 1]
                    + 1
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
                substitution_cost,
                deletion_cost,
                insertion_cost,
            )

            dp[i][j] = best_cost

            # Prefer diagonal alignment when tied.
            if best_cost == substitution_cost:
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
# Character categories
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
# Main
# --------------------------------------------------

def main() -> None:
    device = get_device()

    REPORT_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    print("=" * 60)
    print("OCR error analysis")
    print("=" * 60)

    print(
        f"Device: {device}"
    )

    print(
        f"Checkpoint: "
        f"{CHECKPOINT_PATH.resolve()}"
    )

    if not CHECKPOINT_PATH.exists():
        raise FileNotFoundError(
            f"Checkpoint not found: "
            f"{CHECKPOINT_PATH}"
        )

    # --------------------------------------------------
    # Tokenizer / Dataset
    # --------------------------------------------------

    tokenizer = OCRTokenizer()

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

    # --------------------------------------------------
    # Model
    # --------------------------------------------------

    checkpoint = torch.load(
        CHECKPOINT_PATH,
        map_location=device,
        weights_only=False,
    )

    config = checkpoint.get(
        "config",
        {}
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
        checkpoint["model_state_dict"]
    )

    model = model.to(
        device
    )

    model.eval()

    # --------------------------------------------------
    # Statistics
    # --------------------------------------------------

    references: list[str] = []
    hypotheses: list[str] = []

    substitutions: Counter[
        tuple[str, str]
    ] = Counter()

    deletions: Counter[str] = Counter()

    insertions: Counter[str] = Counter()

    reference_counts: Counter[str] = Counter()

    character_errors: Counter[str] = Counter()

    category_reference_counts: Counter[str] = Counter()

    category_errors: Counter[str] = Counter()

    failures: list[
        dict[str, object]
    ] = []

    total_character_errors = 0
    exact_matches = 0

    # --------------------------------------------------
    # Inference
    # --------------------------------------------------

    with torch.no_grad():

        progress = tqdm(
            loader,
            desc="Analyzing",
        )

        sample_index = 0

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

            for reference, prediction, path in zip(
                batch["texts"],
                predictions,
                batch["paths"],
            ):
                sample_index += 1

                references.append(
                    reference
                )

                hypotheses.append(
                    prediction
                )

                for char in reference:
                    reference_counts[
                        char
                    ] += 1

                    category_reference_counts[
                        char_category(char)
                    ] += 1

                operations = align_strings(
                    reference,
                    prediction,
                )

                sample_errors = 0

                for (
                    operation,
                    ref_char,
                    hyp_char,
                ) in operations:

                    if operation == "equal":
                        continue

                    sample_errors += 1
                    total_character_errors += 1

                    if operation == "sub":
                        substitutions[
                            (
                                ref_char,
                                hyp_char,
                            )
                        ] += 1

                        character_errors[
                            ref_char
                        ] += 1

                        category_errors[
                            char_category(
                                ref_char
                            )
                        ] += 1

                    elif operation == "del":
                        deletions[
                            ref_char
                        ] += 1

                        character_errors[
                            ref_char
                        ] += 1

                        category_errors[
                            char_category(
                                ref_char
                            )
                        ] += 1

                    elif operation == "ins":
                        insertions[
                            hyp_char
                        ] += 1

                        category_errors[
                            "insertion"
                        ] += 1

                if reference == prediction:
                    exact_matches += 1

                else:
                    failures.append(
                        {
                            "sample":
                                sample_index,

                            "image":
                                path,

                            "reference":
                                reference,

                            "prediction":
                                prediction,

                            "edit_distance":
                                sample_errors,
                        }
                    )

    # --------------------------------------------------
    # Overall metrics
    # --------------------------------------------------

    total_reference_chars = sum(
        len(text)
        for text in references
    )

    cer = (
        total_character_errors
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

    # --------------------------------------------------
    # Console report
    # --------------------------------------------------

    print()
    print("=" * 60)
    print("OVERALL")
    print("=" * 60)

    print(
        f"Samples: {len(references):,}"
    )

    print(
        f"Character errors: "
        f"{total_character_errors:,}"
    )

    print(
        f"CER: "
        f"{cer * 100:.2f}%"
    )

    print(
        f"WER: "
        f"{word_error_rate * 100:.2f}%"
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

    print()
    print("=" * 60)
    print("ERROR OPERATIONS")
    print("=" * 60)

    print(
        f"Substitutions: "
        f"{sum(substitutions.values()):,}"
    )

    print(
        f"Deletions: "
        f"{sum(deletions.values()):,}"
    )

    print(
        f"Insertions: "
        f"{sum(insertions.values()):,}"
    )

    print()
    print("=" * 60)
    print("TOP CHARACTER CONFUSIONS")
    print("=" * 60)

    for rank, (
        (ref_char, hyp_char),
        count,
    ) in enumerate(
        substitutions.most_common(
            TOP_CONFUSIONS
        ),
        start=1,
    ):
        print(
            f"{rank:02d}. "
            f"{ref_char!r} -> "
            f"{hyp_char!r}: "
            f"{count}"
        )

    print()
    print("=" * 60)
    print("CATEGORY ERROR RATES")
    print("=" * 60)

    for category in [
        "digit",
        "uppercase",
        "lowercase",
        "space",
    ]:
        reference_count = (
            category_reference_counts[
                category
            ]
        )

        error_count = (
            category_errors[
                category
            ]
        )

        rate = (
            error_count
            / reference_count
            if reference_count
            else 0.0
        )

        print(
            f"{category:10s}: "
            f"{error_count:4d} / "
            f"{reference_count:5d} "
            f"= {rate * 100:.2f}%"
        )

    # --------------------------------------------------
    # Save confusion CSV
    # --------------------------------------------------

    confusion_path = (
        REPORT_DIR
        / "confusions.csv"
    )

    with confusion_path.open(
        "w",
        encoding="utf-8",
        newline="",
    ) as file:

        writer = csv.writer(file)

        writer.writerow(
            [
                "reference",
                "prediction",
                "count",
            ]
        )

        for (
            ref_char,
            hyp_char,
        ), count in substitutions.most_common():

            writer.writerow(
                [
                    ref_char,
                    hyp_char,
                    count,
                ]
            )

    # --------------------------------------------------
    # Save per-character errors
    # --------------------------------------------------

    char_error_path = (
        REPORT_DIR
        / "character_errors.csv"
    )

    with char_error_path.open(
        "w",
        encoding="utf-8",
        newline="",
    ) as file:

        writer = csv.writer(file)

        writer.writerow(
            [
                "character",
                "category",
                "reference_count",
                "error_count",
                "error_rate",
            ]
        )

        for char in sorted(
            reference_counts.keys()
        ):
            count = (
                reference_counts[
                    char
                ]
            )

            errors = (
                character_errors[
                    char
                ]
            )

            rate = (
                errors / count
                if count
                else 0.0
            )

            writer.writerow(
                [
                    char,
                    char_category(char),
                    count,
                    errors,
                    f"{rate:.6f}",
                ]
            )

    # --------------------------------------------------
    # Save insertion/deletion statistics
    # --------------------------------------------------

    operation_path = (
        REPORT_DIR
        / "insertions_deletions.csv"
    )

    with operation_path.open(
        "w",
        encoding="utf-8",
        newline="",
    ) as file:

        writer = csv.writer(file)

        writer.writerow(
            [
                "operation",
                "character",
                "count",
            ]
        )

        for char, count in (
            deletions.most_common()
        ):
            writer.writerow(
                [
                    "deletion",
                    char,
                    count,
                ]
            )

        for char, count in (
            insertions.most_common()
        ):
            writer.writerow(
                [
                    "insertion",
                    char,
                    count,
                ]
            )

    # --------------------------------------------------
    # Save failure samples
    # --------------------------------------------------

    failures.sort(
        key=lambda item: int(
            item["edit_distance"]
        ),
        reverse=True,
    )

    failures_path = (
        REPORT_DIR
        / "failures.csv"
    )

    with failures_path.open(
        "w",
        encoding="utf-8",
        newline="",
    ) as file:

        writer = csv.DictWriter(
            file,
            fieldnames=[
                "sample",
                "image",
                "reference",
                "prediction",
                "edit_distance",
            ],
        )

        writer.writeheader()

        writer.writerows(
            failures
        )

    # --------------------------------------------------
    # Summary TXT
    # --------------------------------------------------

    summary_path = (
        REPORT_DIR
        / "summary.txt"
    )

    with summary_path.open(
        "w",
        encoding="utf-8",
    ) as file:

        file.write(
            "OCR ERROR ANALYSIS\n"
        )

        file.write(
            "=" * 60
            + "\n"
        )

        file.write(
            f"Samples: "
            f"{len(references)}\n"
        )

        file.write(
            f"CER: "
            f"{cer:.6f} "
            f"({cer * 100:.2f}%)\n"
        )

        file.write(
            f"WER: "
            f"{word_error_rate:.6f} "
            f"({word_error_rate * 100:.2f}%)\n"
        )

        file.write(
            f"Sentence accuracy: "
            f"{sentence_accuracy:.6f} "
            f"({sentence_accuracy * 100:.2f}%)\n"
        )

        file.write(
            f"Substitutions: "
            f"{sum(substitutions.values())}\n"
        )

        file.write(
            f"Deletions: "
            f"{sum(deletions.values())}\n"
        )

        file.write(
            f"Insertions: "
            f"{sum(insertions.values())}\n"
        )

        file.write(
            "\nTOP CONFUSIONS\n"
        )

        file.write(
            "-" * 60
            + "\n"
        )

        for (
            ref_char,
            hyp_char,
        ), count in substitutions.most_common(
            TOP_CONFUSIONS
        ):
            file.write(
                f"{ref_char!r} -> "
                f"{hyp_char!r}: "
                f"{count}\n"
            )

    print()
    print("=" * 60)
    print("REPORTS SAVED")
    print("=" * 60)

    print(
        REPORT_DIR.resolve()
    )

    print()
    print(
        "  summary.txt"
    )

    print(
        "  confusions.csv"
    )

    print(
        "  character_errors.csv"
    )

    print(
        "  insertions_deletions.csv"
    )

    print(
        "  failures.csv"
    )


if __name__ == "__main__":
    main()
from __future__ import annotations

import torch
from torch.utils.data import DataLoader

from crnn import CRNN
from ocr_dataset import (
    OCRDataset,
    create_collate_fn,
)
from tokenizer import OCRTokenizer


def main() -> None:
    # --------------------------------------------------
    # Tokenizer
    # --------------------------------------------------

    tokenizer = OCRTokenizer()

    print("=" * 60)
    print("Tokenizer")
    print("=" * 60)

    print(
        f"Vocabulary size: {len(tokenizer)}"
    )

    print(
        f"CTC blank ID: {tokenizer.blank_id}"
    )

    test_text = "Hello AI 2026"

    encoded = tokenizer.encode(
        test_text
    )

    decoded = tokenizer.decode(
        encoded
    )

    print(
        f"Original: {test_text!r}"
    )

    print(
        f"Encoded:  {encoded}"
    )

    print(
        f"Decoded:  {decoded!r}"
    )

    if decoded != test_text:
        raise RuntimeError(
            "Tokenizer round-trip failed."
        )

    # --------------------------------------------------
    # Dataset
    # --------------------------------------------------

    dataset = OCRDataset(
        split_dir="data/synthetic/train",
        tokenizer=tokenizer,
    )

    print()
    print("=" * 60)
    print("Dataset")
    print("=" * 60)

    print(
        f"Dataset size: {len(dataset):,}"
    )

    loader = DataLoader(
        dataset,
        batch_size=4,
        shuffle=False,
        num_workers=0,
        collate_fn=create_collate_fn(
            tokenizer
        ),
    )

    batch = next(
        iter(loader)
    )

    images = batch["images"]
    widths = batch["widths"]

    print()
    print("=" * 60)
    print("Batch")
    print("=" * 60)

    print(
        "Images:",
        tuple(images.shape),
    )

    print(
        "Widths:",
        widths.tolist(),
    )

    print(
        "Target lengths:",
        batch["target_lengths"].tolist(),
    )

    print()

    for index, text in enumerate(
        batch["texts"]
    ):
        print(
            f"[{index}] {text!r}"
        )

    # --------------------------------------------------
    # CRNN
    # --------------------------------------------------

    model = CRNN(
        num_classes=len(tokenizer),
        hidden_size=256,
        num_lstm_layers=2,
    )

    model.eval()

    print()
    print("=" * 60)
    print("CRNN")
    print("=" * 60)

    with torch.no_grad():
        logits = model(
            images
        )

    print(
        "Model output shape:",
        tuple(logits.shape),
    )

    print(
        "Expected format:",
        "[time, batch, classes]",
    )

    output_lengths = model.output_lengths(
        widths
    )

    print(
        "CTC input lengths:",
        output_lengths.tolist(),
    )

    # --------------------------------------------------
    # Structural validation
    # --------------------------------------------------

    time_steps = logits.shape[0]
    batch_size = logits.shape[1]
    num_classes = logits.shape[2]

    if batch_size != images.shape[0]:
        raise RuntimeError(
            "Model batch dimension mismatch."
        )

    if num_classes != len(tokenizer):
        raise RuntimeError(
            "Model class dimension mismatch."
        )

    if int(output_lengths.max()) > time_steps:
        raise RuntimeError(
            "CTC input length exceeds "
            "model time dimension."
        )

    if torch.any(
        output_lengths
        < batch["target_lengths"]
    ):
        raise RuntimeError(
            "CTC sequence is shorter than "
            "its target text."
        )

    # --------------------------------------------------
    # Test CTCLoss itself
    # --------------------------------------------------

    log_probs = torch.nn.functional.log_softmax(
        logits,
        dim=2,
    )

    ctc_loss = torch.nn.CTCLoss(
        blank=tokenizer.blank_id,
        zero_infinity=True,
    )

    loss = ctc_loss(
        log_probs,
        batch["targets"],
        output_lengths,
        batch["target_lengths"],
    )

    print()
    print("=" * 60)
    print("CTC")
    print("=" * 60)

    print(
        "CTC loss:",
        float(loss),
    )

    if not torch.isfinite(loss):
        raise RuntimeError(
            "CTC loss is not finite."
        )

    print()
    print("=" * 60)
    print("MODEL SANITY CHECK PASSED")
    print("=" * 60)


if __name__ == "__main__":
    main()
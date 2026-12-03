from __future__ import annotations

import random
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.optim import Adam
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

SEED = 42

TRAIN_DIR = Path(
    "data/synthetic/train"
)

VAL_DIR = Path(
    "data/synthetic/val"
)

CHECKPOINT_DIR = Path(
    "checkpoints"
)

BEST_CHECKPOINT_PATH = (
    CHECKPOINT_DIR
    / "crnn_balanced_best.pt"
)

LAST_CHECKPOINT_PATH = (
    CHECKPOINT_DIR
    / "crnn_balanced_last.pt"
)

BATCH_SIZE = 8

LEARNING_RATE = 1e-3

EPOCHS = 5

HIDDEN_SIZE = 256

NUM_LSTM_LAYERS = 2


def set_seed(
    seed: int,
) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)

    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(
            seed
        )


def get_device() -> torch.device:
    if torch.cuda.is_available():
        return torch.device(
            "cuda"
        )

    return torch.device(
        "cpu"
    )


def run_train_epoch(
    model: CRNN,
    loader: DataLoader,
    optimizer: torch.optim.Optimizer,
    criterion: nn.CTCLoss,
    device: torch.device,
) -> float:

    model.train()

    running_loss = 0.0

    progress = tqdm(
        loader,
        desc="Train",
        leave=False,
    )

    for batch_index, batch in enumerate(
        progress,
        start=1,
    ):
        images = batch[
            "images"
        ].to(device)

        targets = batch[
            "targets"
        ].to(device)

        target_lengths = batch[
            "target_lengths"
        ].to(device)

        widths = batch[
            "widths"
        ]

        optimizer.zero_grad(
            set_to_none=True
        )

        logits = model(
            images
        )

        log_probs = (
            torch.nn.functional
            .log_softmax(
                logits,
                dim=2,
            )
        )

        input_lengths = (
            model.output_lengths(
                widths
            )
            .to(device)
        )

        loss = criterion(
            log_probs,
            targets,
            input_lengths,
            target_lengths,
        )

        if not torch.isfinite(
            loss
        ):
            raise RuntimeError(
                "Non-finite training loss detected."
            )

        loss.backward()

        torch.nn.utils.clip_grad_norm_(
            model.parameters(),
            max_norm=5.0,
        )

        optimizer.step()

        loss_value = float(
            loss.detach().cpu()
        )

        running_loss += (
            loss_value
        )

        average_loss = (
            running_loss
            / batch_index
        )

        progress.set_postfix(
            loss=f"{loss_value:.4f}",
            avg=f"{average_loss:.4f}",
        )

    return (
        running_loss
        / len(loader)
    )


def run_validation(
    model: CRNN,
    loader: DataLoader,
    criterion: nn.CTCLoss,
    device: torch.device,
) -> float:

    model.eval()

    running_loss = 0.0

    progress = tqdm(
        loader,
        desc="Validation",
        leave=False,
    )

    with torch.no_grad():

        for batch_index, batch in enumerate(
            progress,
            start=1,
        ):
            images = batch[
                "images"
            ].to(device)

            targets = batch[
                "targets"
            ].to(device)

            target_lengths = batch[
                "target_lengths"
            ].to(device)

            widths = batch[
                "widths"
            ]

            logits = model(
                images
            )

            log_probs = (
                torch.nn.functional
                .log_softmax(
                    logits,
                    dim=2,
                )
            )

            input_lengths = (
                model.output_lengths(
                    widths
                )
                .to(device)
            )

            loss = criterion(
                log_probs,
                targets,
                input_lengths,
                target_lengths,
            )

            if not torch.isfinite(
                loss
            ):
                raise RuntimeError(
                    "Non-finite validation "
                    "loss detected."
                )

            loss_value = float(
                loss.detach().cpu()
            )

            running_loss += (
                loss_value
            )

            average_loss = (
                running_loss
                / batch_index
            )

            progress.set_postfix(
                loss=f"{loss_value:.4f}",
                avg=f"{average_loss:.4f}",
            )

    return (
        running_loss
        / len(loader)
    )


def save_checkpoint(
    path: Path,
    model: CRNN,
    optimizer: torch.optim.Optimizer,
    epoch: int,
    train_loss: float,
    val_loss: float,
    tokenizer: OCRTokenizer,
) -> None:

    checkpoint = {
        "model_state_dict":
            model.state_dict(),

        "optimizer_state_dict":
            optimizer.state_dict(),

        "epoch":
            epoch,

        "train_loss":
            train_loss,

        "val_loss":
            val_loss,

        "vocab_size":
            len(tokenizer),

        "blank_id":
            tokenizer.blank_id,

        "config": {
            "batch_size":
                BATCH_SIZE,

            "learning_rate":
                LEARNING_RATE,

            "hidden_size":
                HIDDEN_SIZE,

            "num_lstm_layers":
                NUM_LSTM_LAYERS,

            "seed":
                SEED,
        },
    }

    torch.save(
        checkpoint,
        path,
    )


def main() -> None:
    set_seed(
        SEED
    )

    device = get_device()

    print("=" * 60)
    print("CRNN + CTC training")
    print("=" * 60)

    print(
        f"Device: {device}"
    )

    print(
        f"Epochs: {EPOCHS}"
    )

    print(
        f"Batch size: {BATCH_SIZE}"
    )

    print(
        f"Learning rate: {LEARNING_RATE}"
    )

    # --------------------------------------------------
    # Tokenizer
    # --------------------------------------------------

    tokenizer = OCRTokenizer()

    print(
        f"Vocabulary size: {len(tokenizer)}"
    )

    print(
        f"CTC blank ID: {tokenizer.blank_id}"
    )

    # --------------------------------------------------
    # Datasets
    # --------------------------------------------------

    train_dataset = OCRDataset(
        split_dir=TRAIN_DIR,
        tokenizer=tokenizer,
    )

    val_dataset = OCRDataset(
        split_dir=VAL_DIR,
        tokenizer=tokenizer,
    )

    print(
        f"Train samples: "
        f"{len(train_dataset):,}"
    )

    print(
        f"Validation samples: "
        f"{len(val_dataset):,}"
    )

    collate_fn = create_collate_fn(
        tokenizer
    )

    train_loader = DataLoader(
        train_dataset,
        batch_size=BATCH_SIZE,
        shuffle=True,
        num_workers=0,
        collate_fn=collate_fn,
    )

    val_loader = DataLoader(
        val_dataset,
        batch_size=BATCH_SIZE,
        shuffle=False,
        num_workers=0,
        collate_fn=collate_fn,
    )

    print(
        f"Train batches: "
        f"{len(train_loader)}"
    )

    print(
        f"Validation batches: "
        f"{len(val_loader)}"
    )

    # --------------------------------------------------
    # Model
    # --------------------------------------------------

    model = CRNN(
        num_classes=len(tokenizer),
        hidden_size=HIDDEN_SIZE,
        num_lstm_layers=NUM_LSTM_LAYERS,
    )

    model = model.to(
        device
    )

    parameter_count = sum(
        parameter.numel()
        for parameter in model.parameters()
    )

    print(
        f"Model parameters: "
        f"{parameter_count:,}"
    )

    optimizer = Adam(
        model.parameters(),
        lr=LEARNING_RATE,
    )

    criterion = nn.CTCLoss(
        blank=tokenizer.blank_id,
        zero_infinity=True,
    )

    CHECKPOINT_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    # --------------------------------------------------
    # Training
    # --------------------------------------------------

    best_val_loss = float(
        "inf"
    )

    print()
    print("=" * 60)
    print("Training start")
    print("=" * 60)

    for epoch in range(
        1,
        EPOCHS + 1,
    ):
        print()
        print(
            f"Epoch {epoch}/{EPOCHS}"
        )

        train_loss = run_train_epoch(
            model=model,
            loader=train_loader,
            optimizer=optimizer,
            criterion=criterion,
            device=device,
        )

        val_loss = run_validation(
            model=model,
            loader=val_loader,
            criterion=criterion,
            device=device,
        )

        print(
            f"Train loss      : "
            f"{train_loss:.4f}"
        )

        print(
            f"Validation loss : "
            f"{val_loss:.4f}"
        )

        # Always save the latest model.
        save_checkpoint(
            path=LAST_CHECKPOINT_PATH,
            model=model,
            optimizer=optimizer,
            epoch=epoch,
            train_loss=train_loss,
            val_loss=val_loss,
            tokenizer=tokenizer,
        )

        if val_loss < best_val_loss:
            best_val_loss = (
                val_loss
            )

            save_checkpoint(
                path=BEST_CHECKPOINT_PATH,
                model=model,
                optimizer=optimizer,
                epoch=epoch,
                train_loss=train_loss,
                val_loss=val_loss,
                tokenizer=tokenizer,
            )

            print(
                "Best checkpoint updated."
            )

    print()
    print("=" * 60)
    print("TRAINING COMPLETE")
    print("=" * 60)

    print(
        f"Best validation loss: "
        f"{best_val_loss:.4f}"
    )

    print(
        "Best checkpoint:"
    )

    print(
        BEST_CHECKPOINT_PATH.resolve()
    )

    print(
        "Last checkpoint:"
    )

    print(
        LAST_CHECKPOINT_PATH.resolve()
    )


if __name__ == "__main__":
    main()
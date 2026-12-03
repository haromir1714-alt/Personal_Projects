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

SOURCE_CHECKPOINT = Path(
    "checkpoints/crnn_balanced_best.pt"
)

CHECKPOINT_DIR = Path(
    "checkpoints"
)

BEST_CHECKPOINT_PATH = (
    CHECKPOINT_DIR
    / "crnn_balanced_ft_best.pt"
)

LAST_CHECKPOINT_PATH = (
    CHECKPOINT_DIR
    / "crnn_balanced_ft_last.pt"
)

BATCH_SIZE = 8

# Lower learning rate for continued training.
LEARNING_RATE = 3e-4

ADDITIONAL_EPOCHS = 3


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
        return torch.device("cuda")

    return torch.device("cpu")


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

        if not torch.isfinite(loss):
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

        running_loss += loss_value

        progress.set_postfix(
            loss=f"{loss_value:.4f}",
            avg=(
                f"{running_loss / batch_index:.4f}"
            ),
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

            if not torch.isfinite(loss):
                raise RuntimeError(
                    "Non-finite validation loss detected."
                )

            loss_value = float(
                loss.detach().cpu()
            )

            running_loss += loss_value

            progress.set_postfix(
                loss=f"{loss_value:.4f}",
                avg=(
                    f"{running_loss / batch_index:.4f}"
                ),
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
    hidden_size: int,
    num_lstm_layers: int,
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
                hidden_size,

            "num_lstm_layers":
                num_lstm_layers,

            "seed":
                SEED,

            "continued_from":
                str(SOURCE_CHECKPOINT),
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
    print("Balanced CRNN fine-tuning")
    print("=" * 60)

    print(
        f"Device: {device}"
    )

    print(
        f"Source checkpoint: "
        f"{SOURCE_CHECKPOINT.resolve()}"
    )

    print(
        f"Additional epochs: "
        f"{ADDITIONAL_EPOCHS}"
    )

    print(
        f"Learning rate: "
        f"{LEARNING_RATE}"
    )

    if not SOURCE_CHECKPOINT.exists():
        raise FileNotFoundError(
            f"Checkpoint not found: "
            f"{SOURCE_CHECKPOINT}"
        )

    # --------------------------------------------------
    # Tokenizer
    # --------------------------------------------------

    tokenizer = OCRTokenizer()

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
        f"Train samples: "
        f"{len(train_dataset):,}"
    )

    print(
        f"Validation samples: "
        f"{len(val_dataset):,}"
    )

    # --------------------------------------------------
    # Load checkpoint
    # --------------------------------------------------

    checkpoint = torch.load(
        SOURCE_CHECKPOINT,
        map_location=device,
        weights_only=False,
    )

    config = checkpoint.get(
        "config",
        {},
    )

    hidden_size = config.get(
        "hidden_size",
        256,
    )

    num_lstm_layers = config.get(
        "num_lstm_layers",
        2,
    )

    model = CRNN(
        num_classes=len(tokenizer),
        hidden_size=hidden_size,
        num_lstm_layers=num_lstm_layers,
    )

    model.load_state_dict(
        checkpoint[
            "model_state_dict"
        ]
    )

    model = model.to(
        device
    )

    # --------------------------------------------------
    # Optimizer
    # --------------------------------------------------

    optimizer = Adam(
        model.parameters(),
        lr=LEARNING_RATE,
    )

    # Continue with the previous Adam state
    # when available.
    optimizer_state = checkpoint.get(
        "optimizer_state_dict"
    )

    if optimizer_state is not None:
        optimizer.load_state_dict(
            optimizer_state
        )

        # Override old LR after loading state.
        for parameter_group in (
            optimizer.param_groups
        ):
            parameter_group[
                "lr"
            ] = LEARNING_RATE

    criterion = nn.CTCLoss(
        blank=tokenizer.blank_id,
        zero_infinity=True,
    )

    # --------------------------------------------------
    # Epoch numbering
    # --------------------------------------------------

    start_epoch = int(
        checkpoint.get(
            "epoch",
            0,
        )
    )

    original_val_loss = float(
        checkpoint.get(
            "val_loss",
            float("inf"),
        )
    )

    best_val_loss = original_val_loss

    print(
        f"Starting after epoch: "
        f"{start_epoch}"
    )

    print(
        f"Current best validation loss: "
        f"{best_val_loss:.4f}"
    )

    CHECKPOINT_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    # --------------------------------------------------
    # Fine-tuning
    # --------------------------------------------------

    for offset in range(
        1,
        ADDITIONAL_EPOCHS + 1,
    ):
        epoch = (
            start_epoch
            + offset
        )

        print()
        print(
            f"Epoch {epoch}"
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

        save_checkpoint(
            path=LAST_CHECKPOINT_PATH,
            model=model,
            optimizer=optimizer,
            epoch=epoch,
            train_loss=train_loss,
            val_loss=val_loss,
            tokenizer=tokenizer,
            hidden_size=hidden_size,
            num_lstm_layers=num_lstm_layers,
        )

        if val_loss < best_val_loss:
            best_val_loss = val_loss

            save_checkpoint(
                path=BEST_CHECKPOINT_PATH,
                model=model,
                optimizer=optimizer,
                epoch=epoch,
                train_loss=train_loss,
                val_loss=val_loss,
                tokenizer=tokenizer,
                hidden_size=hidden_size,
                num_lstm_layers=num_lstm_layers,
            )

            print(
                "Fine-tuned best checkpoint updated."
            )

    print()
    print("=" * 60)
    print("FINE-TUNING COMPLETE")
    print("=" * 60)

    print(
        f"Original validation loss: "
        f"{original_val_loss:.4f}"
    )

    print(
        f"Best validation loss: "
        f"{best_val_loss:.4f}"
    )

    if BEST_CHECKPOINT_PATH.exists():
        print(
            "Fine-tuned best checkpoint:"
        )

        print(
            BEST_CHECKPOINT_PATH.resolve()
        )
    else:
        print(
            "No fine-tuned epoch improved "
            "the original best checkpoint."
        )

    print(
        "Fine-tuned last checkpoint:"
    )

    print(
        LAST_CHECKPOINT_PATH.resolve()
    )


if __name__ == "__main__":
    main()
from __future__ import annotations

import torch
from torch import nn


class CRNN(nn.Module):
    """
    CRNN baseline for one-line handwriting recognition.

    Architecture:

        grayscale image
            ↓
        CNN feature extractor
            ↓
        width-wise feature sequence
            ↓
        bidirectional LSTM
            ↓
        linear classifier
            ↓
        CTC logits

    Input:
        [batch, 1, 64, width]

    Output:
        [time, batch, num_classes]
    """

    def __init__(
        self,
        num_classes: int,
        hidden_size: int = 256,
        num_lstm_layers: int = 2,
    ) -> None:
        super().__init__()

        self.num_classes = num_classes

        self.cnn = nn.Sequential(

            # 64 x W
            nn.Conv2d(
                1,
                64,
                kernel_size=3,
                padding=1,
            ),
            nn.BatchNorm2d(64),
            nn.ReLU(inplace=True),

            # 32 x W/2
            nn.MaxPool2d(
                kernel_size=2,
                stride=2,
            ),

            nn.Conv2d(
                64,
                128,
                kernel_size=3,
                padding=1,
            ),
            nn.BatchNorm2d(128),
            nn.ReLU(inplace=True),

            # 16 x W/4
            nn.MaxPool2d(
                kernel_size=2,
                stride=2,
            ),

            nn.Conv2d(
                128,
                256,
                kernel_size=3,
                padding=1,
            ),
            nn.BatchNorm2d(256),
            nn.ReLU(inplace=True),

            nn.Conv2d(
                256,
                256,
                kernel_size=3,
                padding=1,
            ),
            nn.BatchNorm2d(256),
            nn.ReLU(inplace=True),

            # Reduce height only.
            # Width is preserved from this point.
            nn.MaxPool2d(
                kernel_size=(2, 1),
                stride=(2, 1),
            ),

            nn.Conv2d(
                256,
                256,
                kernel_size=3,
                padding=1,
            ),
            nn.BatchNorm2d(256),
            nn.ReLU(inplace=True),

            # Convert remaining height dimension
            # into a single feature row.
            nn.AdaptiveAvgPool2d(
                (1, None)
            ),
        )

        self.rnn = nn.LSTM(
            input_size=256,
            hidden_size=hidden_size,
            num_layers=num_lstm_layers,
            batch_first=True,
            bidirectional=True,
            dropout=(
                0.1
                if num_lstm_layers > 1
                else 0.0
            ),
        )

        self.classifier = nn.Linear(
            hidden_size * 2,
            num_classes,
        )

    def forward(
        self,
        images: torch.Tensor,
    ) -> torch.Tensor:
        """
        Args:
            images:
                [B, 1, 64, W]

        Returns:
            logits:
                [T, B, C]

                T = sequence length
                B = batch size
                C = vocabulary size
        """

        features = self.cnn(
            images
        )

        # CNN:
        # [B, C, 1, W']
        #
        # Remove height dimension:
        features = features.squeeze(2)

        # [B, C, W']
        #
        # Convert width into sequence/time:
        features = features.permute(
            0,
            2,
            1,
        )

        # [B, W', C]
        sequence, _ = self.rnn(
            features
        )

        # [B, W', hidden * 2]
        logits = self.classifier(
            sequence
        )

        # CTCLoss convention:
        # [T, B, C]
        logits = logits.permute(
            1,
            0,
            2,
        )

        return logits

    @staticmethod
    def output_lengths(
        input_widths: torch.Tensor,
    ) -> torch.Tensor:
        """
        Calculate sequence lengths after CNN downsampling.

        Width is halved by the first MaxPool2d
        and halved again by the second MaxPool2d.

        Later pooling only reduces height.

        Therefore:

            output_width = floor(floor(width / 2) / 2)

        which is equivalent to floor(width / 4)
        for positive integer widths.
        """

        return torch.div(
            input_widths,
            4,
            rounding_mode="floor",
        )
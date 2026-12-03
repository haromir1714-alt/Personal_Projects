from __future__ import annotations

import string
from typing import Iterable


class OCRTokenizer:
    """
    Character-level tokenizer for the first OCR baseline.

    Vocabulary:
        0 = CTC blank
        1-10 = digits
        11-36 = uppercase letters
        37-62 = lowercase letters
        63 = space

    The CTC blank token is not part of normal text.
    """

    BLANK_TOKEN = "<blank>"

    def __init__(self) -> None:
        characters = (
            string.digits
            + string.ascii_uppercase
            + string.ascii_lowercase
            + " "
        )

        self.tokens = [
            self.BLANK_TOKEN,
            *characters,
        ]

        self.token_to_id = {
            token: index
            for index, token in enumerate(self.tokens)
        }

        self.id_to_token = {
            index: token
            for token, index in self.token_to_id.items()
        }

        self.blank_id = self.token_to_id[
            self.BLANK_TOKEN
        ]

    def __len__(self) -> int:
        return len(self.tokens)

    def encode(
        self,
        text: str,
    ) -> list[int]:
        """
        Convert a string into character IDs.
        """

        encoded: list[int] = []

        for char in text:
            if char not in self.token_to_id:
                raise ValueError(
                    f"Unsupported character: {char!r}"
                )

            encoded.append(
                self.token_to_id[char]
            )

        return encoded

    def decode(
        self,
        token_ids: Iterable[int],
    ) -> str:
        """
        Decode IDs without CTC collapsing.
        """

        characters: list[str] = []

        for token_id in token_ids:
            token_id = int(token_id)

            if token_id == self.blank_id:
                continue

            token = self.id_to_token.get(
                token_id
            )

            if token is None:
                raise ValueError(
                    f"Unknown token ID: {token_id}"
                )

            characters.append(token)

        return "".join(characters)

    def decode_ctc(
        self,
        token_ids: Iterable[int],
    ) -> str:
        """
        Perform greedy CTC decoding.

        Example:

            H H <blank> e e <blank> l

        becomes:

            Hel
        """

        characters: list[str] = []

        previous_id: int | None = None

        for token_id in token_ids:
            token_id = int(token_id)

            if (
                token_id != self.blank_id
                and token_id != previous_id
            ):
                token = self.id_to_token.get(
                    token_id
                )

                if token is None:
                    raise ValueError(
                        f"Unknown token ID: {token_id}"
                    )

                characters.append(token)

            previous_id = token_id

        return "".join(characters)
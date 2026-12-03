from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

from emnist_chars import EMNISTByClass


TEST_CHARACTERS = [
    "9",
    "A",
    "Z",
    "a",
    "z",
]


def transform_a(image: Image.Image) -> Image.Image:
    """
    Candidate A:
    transpose across the main diagonal.
    """
    return image.transpose(Image.Transpose.TRANSPOSE)


def transform_b(image: Image.Image) -> Image.Image:
    """
    Candidate B:
    transpose + horizontal flip.
    """
    image = image.transpose(Image.Transpose.TRANSPOSE)
    return ImageOps.mirror(image)


def create_orientation_comparison(
    dataset: EMNISTByClass,
    output_path: Path,
    samples_per_char: int = 5,
) -> None:
    """
    Compare three versions:

        ORIGINAL
        A = transpose
        B = transpose + horizontal flip
    """

    preview_size = 56
    cell_width = 64
    row_height = 200
    label_width = 60

    width = label_width + samples_per_char * cell_width
    height = len(TEST_CHARACTERS) * row_height

    sheet = Image.new(
        "L",
        (width, height),
        color=255,
    )

    draw = ImageDraw.Draw(sheet)

    for row, char in enumerate(TEST_CHARACTERS):
        base_y = row * row_height

        draw.text(
            (5, base_y + 85),
            char,
            fill=0,
        )

        draw.text(
            (5, base_y + 10),
            "ORG",
            fill=0,
        )

        draw.text(
            (5, base_y + 70),
            "A",
            fill=0,
        )

        draw.text(
            (5, base_y + 130),
            "B",
            fill=0,
        )

        for column in range(samples_per_char):
            original = dataset.get(
                char,
                index=column,
            )

            candidate_a = transform_a(original)
            candidate_b = transform_b(original)

            versions = [
                original,
                candidate_a,
                candidate_b,
            ]

            for version_index, image in enumerate(versions):
                image = image.resize(
                    (preview_size, preview_size),
                    Image.Resampling.NEAREST,
                )

                x = (
                    label_width
                    + column * cell_width
                    + 4
                )

                y = (
                    base_y
                    + 4
                    + version_index * 60
                )

                sheet.paste(
                    image,
                    (x, y),
                )

        # Separator between characters
        draw.line(
            (
                0,
                base_y + row_height - 1,
                width,
                base_y + row_height - 1,
            ),
            fill=180,
        )

    output_path.parent.mkdir(
        parents=True,
        exist_ok=True,
    )

    sheet.save(output_path)


def main() -> None:
    root = Path("data/raw")

    dataset = EMNISTByClass(
        root=root,
        train=True,
        download=False,
    )

    output_path = Path(
        "reports/samples/emnist_orientation_comparison.png"
    )

    print("=" * 60)
    print("EMNIST orientation comparison")
    print("=" * 60)

    print("\nCreating comparison image...")

    create_orientation_comparison(
        dataset=dataset,
        output_path=output_path,
    )

    print("\nCreated:")
    print(output_path.resolve())

    print("\nComparison:")
    print("ORG = current torchvision image")
    print("A   = transpose")
    print("B   = transpose + horizontal flip")

    print(
        "\nOpen the PNG and determine which row "
        "shows normal readable handwriting."
    )


if __name__ == "__main__":
    main()
"""Generate a small, original English PDF for manual checks."""
from services.config import ROOT
from tests.fixtures import make_pdf


def main():
    folder = ROOT / "examples"
    folder.mkdir(exist_ok=True)
    target = folder / "sample.pdf"
    try:
        with target.open("xb") as handle:
            handle.write(make_pdf())
        print("Created: examples/sample.pdf")
    except FileExistsError:
        print("Already exists; unchanged: examples/sample.pdf")


if __name__ == "__main__":
    main()

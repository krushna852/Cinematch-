"""Download MovieLens (ml-latest-small) from GroupLens, verify its checksum and build the catalogue files the web app reads.

MovieLens data may not be redistributed, so it is not shipped with the source. Run this once per checkout, from the
repository root, using the Python environment that has machine-learning/requirements.txt installed:

    python scripts/setup-catalogue.py                       # writes data/processed/dev-catalog
    python scripts/setup-catalogue.py --out /path/to/dir    # custom output folder

Output (movies.json, tfidf-csr.json, neighbours.json) is derived from MovieLens: keep it private and do not redistribute it.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import re
import subprocess
import sys
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

BASE = "https://files.grouplens.org/datasets/movielens/ml-latest-small"
ROOT = Path(__file__).resolve().parent.parent


def fetch(url: str) -> bytes:
    """HTTPS download with certificate verification. Falls back to the system curl when Python's certificate store is incomplete."""
    try:
        with urllib.request.urlopen(url, timeout=60) as r:  # noqa: S310 - fixed https GroupLens URL
            return r.read()
    except urllib.error.URLError as exc:
        print(f"Python download failed ({exc.reason}); retrying with curl ...")
        return subprocess.run(["curl", "-fsSL", "--max-time", "120", url], check=True, capture_output=True).stdout


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=ROOT / "data" / "processed" / "dev-catalog")
    ap.add_argument("--raw", type=Path, default=ROOT / "data" / "raw")
    ap.add_argument("--skip-download", action="store_true", help="use an already extracted <raw>/ml-latest-small folder (downloaded manually from GroupLens)")
    args = ap.parse_args()
    args.out = args.out.resolve()
    args.raw = args.raw.resolve()

    if not args.skip_download:
        print("Downloading ml-latest-small.zip from GroupLens ...")
        blob = fetch(f"{BASE}.zip")
        published = fetch(f"{BASE}.zip.md5").decode("utf-8", "replace")
        m = re.search(r"\b([0-9a-fA-F]{32})\b", published)
        if not m:
            print("Could not read the published MD5 checksum; refusing to continue.", file=sys.stderr)
            return 1
        actual = hashlib.md5(blob).hexdigest()  # noqa: S324 - integrity check against the publisher's MD5, not a security control
        if actual.lower() != m.group(1).lower():
            print(f"Checksum mismatch (published {m.group(1)}, downloaded {actual}); refusing to continue.", file=sys.stderr)
            return 1
        print(f"Checksum OK ({actual}).")

        args.raw.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(io.BytesIO(blob)) as z:
            z.extractall(args.raw)
    data_dir = args.raw / "ml-latest-small"
    if not (data_dir / "movies.csv").exists():
        print(f"Unexpected archive layout: {data_dir}/movies.csv not found.", file=sys.stderr)
        return 1

    args.out.mkdir(parents=True, exist_ok=True)
    print(f"Building catalogue into {args.out} ...")
    subprocess.run(
        [sys.executable, "-m", "training.export_dev_catalog", "--data", str(data_dir), "--out", str(args.out)],
        cwd=ROOT / "machine-learning",
        check=True,
    )
    print("Done. Set DEV_CATALOG_DIR to this folder.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

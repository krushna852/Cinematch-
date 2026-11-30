"""CLI: python -m enrichment.run_tmdb_enrichment [--limit N].

Needs TMDB_READ_ACCESS_TOKEN (environment or the git-ignored apps/web-app/.env.local) and TMDB_TERMS_ACK.
"""
import argparse
import json
import os
import sys
from pathlib import Path

from enrichment.tmdb_pipeline import TmdbClient, TmdbFatal, coverage_report, enrich, load_env_file, read_links

ROOT = Path(__file__).resolve().parents[2]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int)
    ap.add_argument("--links", type=Path, default=ROOT / "data/raw/ml-latest-small-download/ml-latest-small/links.csv")
    ap.add_argument("--out", type=Path, default=ROOT / "data/tmdb-cache")
    a = ap.parse_args()
    load_env_file(ROOT / "apps/web-app/.env.local")
    token = os.environ.get("TMDB_READ_ACCESS_TOKEN", "")
    if not token or token.startswith("<"):
        print("TMDB_READ_ACCESS_TOKEN is not set (put it in apps/web-app/.env.local, which is git-ignored).", file=sys.stderr)
        return 2
    pairs, dups, missing = read_links(a.links)
    try:
        summary = enrich(pairs, a.out, TmdbClient(token), limit=a.limit)
    except TmdbFatal as e:
        print(f"FATAL: {e}", file=sys.stderr)
        return 3
    print(json.dumps({**summary, **coverage_report(a.out, len(pairs) + missing, dups, missing)}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

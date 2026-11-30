# Data setup (MovieLens catalogue)

CineMatch AI's catalogue, community ratings, tags and recommendation model are derived from **MovieLens `ml-latest-small`** (GroupLens Research, University of Minnesota). The licence allows research and educational use and **forbids redistribution**, so neither the dataset nor anything derived from it is shipped in this archive. You rebuild it locally from the publisher's download.

## One command

```bash
# from the repository root, using the Python environment with machine-learning/requirements.txt installed
python scripts/setup-catalogue.py                      # -> data/processed/dev-catalog
```

The script downloads `https://files.grouplens.org/datasets/movielens/ml-latest-small.zip`, verifies it against GroupLens' published MD5 file (it stops on any mismatch), extracts it to `data/raw/`, and runs `machine-learning/training/export_dev_catalog.py`. If your network or Python certificate store blocks the download, fetch the zip manually, extract it to `data/raw/ml-latest-small/`, and run `python scripts/setup-catalogue.py --skip-download`.

Output (git-ignored, keep it private): `movies.json`, `tfidf-csr.json`, `neighbours.json`, `meta.json`. The export is deterministic: rebuilding from the same dataset gives byte-identical files.

Point the app at it with `DEV_CATALOG_DIR` (absolute path in production).

## Catalogue rows for the database

The production backend stores user data keyed by film. The film identity table is populated from MovieLens' `links.csv`:

```bash
cd machine-learning
python -m enrichment.catalogue_import --data ../data/raw/ml-latest-small --out ../data/processed/catalogue-import
cd ..
node scripts/insforge-apply.mjs seed --project-id <your-project-id>
```

Mapping rule: a film is importable only when `links.csv` gives it a TMDB number that no other MovieLens film also claims (this number is used purely as a database key; the app makes no TMDB calls). Films without one stay browsable but cannot be saved to a watchlist; the importer writes them to `unmapped.csv` with the reason and never invents an identifier. For `ml-latest-small` this is 9,732 importable films, 8 without a link and 2 with duplicate links.

## Other data

- `apps/web-app/src/lib/latest/initial.json` is a verified Wikidata snapshot (CC0) of recent releases; refresh it with `node scripts/refresh-latest-wikidata.mjs`. No API key is needed.
- Posters and banners are not stored in the repository; see `NOTICE.md` for the Trakt terms.
- To evaluate the recommender: `cd machine-learning && python -m evaluation.evaluate --help` and `docs/academic-report/` for the published results.

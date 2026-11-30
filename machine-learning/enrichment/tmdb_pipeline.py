"""TMDB metadata enrichment (DISPLAY-ONLY data source).

TMDB API terms (verified 2026-11-24 at themoviedb.org/api-terms-of-use) prohibit using TMDB content "in
connection with, including for training" an ML/AI application, and caching for longer than 6 months. So:
  * output is for display/metadata only and must never be fed to the recommender or evaluation code;
  * every record carries fetched_at / expires_at (150 days, inside the 6-month cache limit);
  * the pipeline refuses to run unless TMDB_TERMS_ACK is set, forcing an explicit owner decision.
The read-access token is read from the environment only (load an ignored .env file; never pass it as an argument).
Nothing is fabricated: a missing field stays null and failures are written to failed.jsonl.
"""
from __future__ import annotations

import csv
import json
import os
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable, Iterable

API_BASE = "https://api.themoviedb.org/3"
CACHE_DAYS = 150
ACK_VALUE = "display-only-noncommercial"

Transport = Callable[[str, dict], "tuple[int, dict, bytes]"]


class TmdbFatal(Exception):
    """Authentication or configuration problem: retrying cannot help."""


class TmdbNotFound(Exception):
    pass


def urllib_transport(url: str, headers: dict) -> tuple[int, dict, bytes]:
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:  # non-2xx still carries a status and headers
        return e.code, dict(e.headers or {}), e.read()


def load_env_file(path: Path) -> None:
    """Minimal KEY=VALUE loader for an ignored env file. Existing environment variables win."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


@dataclass
class TmdbClient:
    token: str
    transport: Transport = urllib_transport
    max_retries: int = 5
    base_delay: float = 1.0
    sleep: Callable[[float], None] = time.sleep
    min_interval: float = 0.05  # ~20 req/s, far below TMDB's documented ~50 req/s ceiling
    _last: float = 0.0

    def get(self, path: str, params: dict | None = None) -> dict:
        q = "&".join(f"{k}={v}" for k, v in (params or {}).items())
        url = f"{API_BASE}{path}" + (f"?{q}" if q else "")
        headers = {"Authorization": f"Bearer {self.token}", "accept": "application/json"}
        for attempt in range(self.max_retries + 1):
            wait = self.min_interval - (time.monotonic() - self._last)
            if wait > 0:
                self.sleep(wait)
            self._last = time.monotonic()
            status, hdrs, body = self.transport(url, headers)
            if status == 200:
                return json.loads(body)
            if status == 404:
                raise TmdbNotFound(path)
            if status in (401, 403):
                raise TmdbFatal(f"TMDB rejected the credentials (HTTP {status})")
            if status == 429 or status >= 500:
                if attempt == self.max_retries:
                    raise RuntimeError(f"TMDB HTTP {status} after {attempt + 1} attempts")
                lower = {k.lower(): v for k, v in hdrs.items()}
                retry_after = lower.get("retry-after")
                delay = float(retry_after) if retry_after and retry_after.replace(".", "", 1).isdigit() else self.base_delay * 2**attempt
                self.sleep(min(delay, 60.0))
                continue
            raise RuntimeError(f"TMDB unexpected HTTP {status} for {path}")
        raise RuntimeError("unreachable")


def _year(date: str | None) -> int | None:
    return int(date[:4]) if date and len(date) >= 4 and date[:4].isdigit() else None


def normalise_movie(raw: dict, now: datetime) -> dict:
    """Map a /movie/{id} response (append_to_response=credits,videos,images,watch/providers) to our record."""
    credits = raw.get("credits") or {}
    crew = credits.get("crew") or []
    director = next((c.get("name") for c in crew if c.get("job") == "Director"), None)
    videos = (raw.get("videos") or {}).get("results") or []
    trailers = [
        {"site": "YouTube", "key": v["key"], "name": v.get("name"), "official": bool(v.get("official"))}
        for v in videos
        if v.get("site") == "YouTube" and v.get("type") == "Trailer" and v.get("key")
    ]
    trailers.sort(key=lambda t: not t["official"])
    posters = (raw.get("images") or {}).get("posters") or []
    alt = [p["file_path"] for p in posters if p.get("file_path") and p["file_path"] != raw.get("poster_path") and p.get("iso_639_1") in (None, "en")]
    providers = {}
    for region, entry in ((raw.get("watch/providers") or {}).get("results") or {}).items():
        providers[region] = {
            kind: [{"id": p["provider_id"], "name": p["provider_name"]} for p in entry.get(kind, [])]
            for kind in ("flatrate", "rent", "buy")
            if entry.get(kind)
        }
    return {
        "tmdb_id": raw["id"],
        "title": raw.get("title"),
        "original_title": raw.get("original_title"),
        "release_date": raw.get("release_date") or None,
        "year": _year(raw.get("release_date")),
        "genres": [g["name"] for g in raw.get("genres") or []],
        "original_language": raw.get("original_language"),
        "overview": raw.get("overview") or None,
        "poster_path": raw.get("poster_path"),
        "alt_poster_paths": alt[:3],
        "backdrop_path": raw.get("backdrop_path"),
        "vote_average": raw.get("vote_average"),
        "vote_count": raw.get("vote_count"),
        "director": director,
        "cast": [c["name"] for c in (credits.get("cast") or [])[:10] if c.get("name")],
        "trailers": trailers[:3],
        "watch_providers": providers,
        "fetched_at": now.isoformat(),
        "expires_at": (now + timedelta(days=CACHE_DAYS)).isoformat(),
        "use": "display-only; do not use for ML training or evaluation",
    }


def read_links(links_csv: Path) -> tuple[list[tuple[int, int]], dict[int, list[int]], int]:
    """Returns (unique (movieId, tmdbId) pairs, duplicate tmdbId -> movieIds, rows without a tmdbId)."""
    by_tmdb: dict[int, list[int]] = {}
    missing = 0
    with links_csv.open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            if not row["tmdbId"].strip():
                missing += 1
                continue
            by_tmdb.setdefault(int(row["tmdbId"]), []).append(int(row["movieId"]))
    pairs = [(ids[0], t) for t, ids in by_tmdb.items()]
    return pairs, {t: ids for t, ids in by_tmdb.items() if len(ids) > 1}, missing


def _done_ids(path: Path, *, skip_retry: bool = False) -> set[int]:
    if not path.exists():
        return set()
    rows = [json.loads(l) for l in path.read_text(encoding="utf-8").splitlines() if l.strip()]
    return {r["tmdb_id"] for r in rows if not (skip_retry and r.get("retry"))}


def enrich(
    pairs: Iterable[tuple[int, int]],
    out_dir: Path,
    client: TmdbClient,
    *,
    movielens_years: dict[int, int] | None = None,
    limit: int | None = None,
    now: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
) -> dict:
    """Resumable: ids already in ok.jsonl or permanently failed (404) are skipped; progress is appended per item.
    Transient failures are logged with retry=true and are retried on the next run."""
    if os.environ.get("TMDB_TERMS_ACK") != ACK_VALUE:
        raise TmdbFatal(
            f"Refusing to call TMDB: set TMDB_TERMS_ACK={ACK_VALUE} only after confirming display-only, non-commercial "
            "use (TMDB terms forbid ML-training use and commercial use without a written agreement)."
        )
    out_dir.mkdir(parents=True, exist_ok=True)
    ok_path, fail_path = out_dir / "ok.jsonl", out_dir / "failed.jsonl"
    done = _done_ids(ok_path) | _done_ids(fail_path, skip_retry=True)
    fetched = failed = skipped = mismatches = 0
    with ok_path.open("a", encoding="utf-8") as ok, fail_path.open("a", encoding="utf-8") as bad:
        for movie_id, tmdb_id in pairs:
            if limit is not None and fetched + failed >= limit:
                break
            if tmdb_id in done:
                skipped += 1
                continue
            try:
                raw = client.get(
                    f"/movie/{tmdb_id}",
                    {"append_to_response": "credits,videos,images,watch/providers", "include_image_language": "en,null"},
                )
                rec = normalise_movie(raw, now())
                rec["movie_id"] = movie_id
                ml_year = (movielens_years or {}).get(movie_id)
                rec["year_mismatch"] = bool(ml_year and rec["year"] and abs(ml_year - rec["year"]) > 1)
                mismatches += rec["year_mismatch"]
                ok.write(json.dumps(rec, ensure_ascii=False) + "\n")
                ok.flush()
                fetched += 1
            except TmdbNotFound:
                bad.write(json.dumps({"tmdb_id": tmdb_id, "movie_id": movie_id, "reason": "not_found"}) + "\n")
                bad.flush()
                failed += 1
            except TmdbFatal:
                raise
            except Exception as e:
                bad.write(json.dumps({"tmdb_id": tmdb_id, "movie_id": movie_id, "reason": "error", "detail": str(e)[:200], "retry": True}) + "\n")
                bad.flush()
                failed += 1
    summary = {"fetched": fetched, "failed": failed, "skipped_already_done": skipped, "year_mismatches": mismatches}
    (out_dir / "checkpoint.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def coverage_report(out_dir: Path, total_links: int, duplicates: dict[int, list[int]], missing_tmdb: int) -> dict:
    """Real poster coverage (counted from TMDB data), reported separately from visual fallback coverage."""
    rows = [json.loads(l) for l in (out_dir / "ok.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
    with_poster = sum(1 for r in rows if r.get("poster_path"))
    return {
        "movielens_links": total_links,
        "without_tmdb_id": missing_tmdb,
        "duplicate_tmdb_ids": len(duplicates),
        "enriched": len(rows),
        "real_poster_coverage": round(with_poster / len(rows), 4) if rows else None,
        "with_backdrop": sum(1 for r in rows if r.get("backdrop_path")),
        "with_trailer": sum(1 for r in rows if r.get("trailers")),
        "year_mismatches": sum(1 for r in rows if r.get("year_mismatch")),
        "visual_fallback_needed": len(rows) - with_poster,
    }

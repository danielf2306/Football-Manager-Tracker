#!/usr/bin/env python3
"""
fetch_photos_from_wikipedia.py — Try to find + upload a headshot for each
tracker player who still needs one, by looking them up on Wikipedia.

For every row in the "players still need a photo" TSV (from
/api/admin/players-missing-photo-with-fm-id), the script:

  1. Searches Wikipedia (English by default, then Hebrew) for the
     player's real name.
  2. If it finds a page, pulls the page's lead thumbnail via the
     MediaWiki pageimages API.
  3. Downloads the thumbnail, downsizes to 128 px WEBP, and posts to
     /api/admin/import-photos-by-fm-id (upserts by fm_id).

It's honest about what it can't find: unfound players are printed at
the end with the exact fm_id + name to hunt down manually. Nothing is
guessed — no photo is uploaded unless the Wikipedia page was found and
had a real lead image.

Prerequisites:
    - Python 3.10+; `pip install requests Pillow`.
    - Run "Step 1 — FM ID mapping" first so tracker rows have fm_id.
    - Save your TSV (from the app's Step 2 "Still need a photo" panel)
      to a file, or pass --from-api to fetch it live.

Usage:
    # From a saved TSV
    python scripts/fetch_photos_from_wikipedia.py \\
        --tsv still_needed.tsv \\
        --api-url https://your-app.onrender.com \\
        --password APP_PASSWORD

    # Pull the list live from the tracker
    python scripts/fetch_photos_from_wikipedia.py \\
        --from-api \\
        --api-url https://your-app.onrender.com \\
        --password APP_PASSWORD

    # Preview what would happen without uploading
    python scripts/fetch_photos_from_wikipedia.py \\
        --tsv still_needed.tsv \\
        --api-url http://localhost:3000 \\
        --dry-run

Wikipedia coverage falls off fast for lower-league / academy players.
Israeli-league locals in particular usually don't have a page — expect
Wikipedia to cover the internationals + big-league imports. Everyone
else you'll still need to hunt down in a facepack.
"""

from __future__ import annotations

import argparse
import base64
import csv
import io
import re
import sys
import time
from pathlib import Path
from typing import Iterable

try:
    import requests  # type: ignore
except ImportError:
    sys.exit("Please install the 'requests' package: pip install requests")

try:
    from PIL import Image  # type: ignore
except ImportError:
    sys.exit("Please install Pillow: pip install Pillow")


BATCH_SIZE = 20
TARGET_DIM = 128
WEBP_QUALITY = 82
# We ask Wikipedia for a slightly bigger thumb than we need so downsizing
# can produce a sharp 128 px result.
WIKI_THUMB_PX = 300
UA = "FM-Stats-Tracker-Photo-Fetcher/1.0 (github.com/danielf2306/Football-Manager-Tracker)"


def login(session: requests.Session, api_url: str, password: str) -> None:
    resp = session.post(
        f"{api_url.rstrip('/')}/api/auth/login",
        json={"password": password},
        timeout=15,
    )
    resp.raise_for_status()


def fetch_targets_from_api(session: requests.Session, api_url: str) -> list[dict]:
    resp = session.get(
        f"{api_url.rstrip('/')}/api/admin/players-missing-photo-with-fm-id?format=json",
        timeout=30,
    )
    resp.raise_for_status()
    return resp.json().get("players", [])


def parse_tsv(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f, delimiter="\t")
        rows: list[dict] = []
        for r in reader:
            fm_id = r.get("fm_id", "").strip()
            if not fm_id.isdigit():
                continue
            rows.append({
                "fm_id": int(fm_id),
                "name": r.get("name", "").strip(),
                "full_name": r.get("full_name", "").strip(),
                "position": r.get("position", "").strip(),
                "main_team": r.get("main_team", "").strip(),
            })
        return rows


def wiki_search_page(session: requests.Session, query: str, lang: str) -> str | None:
    """Return the best-matching page title for a search string, or None."""
    if not query.strip():
        return None
    resp = session.get(
        f"https://{lang}.wikipedia.org/w/api.php",
        params={
            "action": "query",
            "list": "search",
            "srsearch": query,
            "srlimit": 1,
            "format": "json",
        },
        timeout=15,
    )
    if not resp.ok:
        return None
    hits = resp.json().get("query", {}).get("search", [])
    return hits[0]["title"] if hits else None


def wiki_lead_image_url(session: requests.Session, title: str, lang: str) -> str | None:
    """Ask the MediaWiki API for a page's thumbnail (its infobox image)."""
    resp = session.get(
        f"https://{lang}.wikipedia.org/w/api.php",
        params={
            "action": "query",
            "titles": title,
            "prop": "pageimages",
            "piprop": "thumbnail|original",
            "pithumbsize": WIKI_THUMB_PX,
            "format": "json",
        },
        timeout=15,
    )
    if not resp.ok:
        return None
    pages = resp.json().get("query", {}).get("pages", {})
    for page in pages.values():
        thumb = page.get("thumbnail") or {}
        src = thumb.get("source")
        if src:
            return src
    return None


def find_wiki_photo(session: requests.Session, row: dict) -> tuple[str, str] | None:
    """Return (image_url, page_title) or None. Tries the full name first
    (with 'footballer' qualifier), then the OCR name, in en → he."""
    display = row.get("full_name") or row["name"]
    if not display:
        return None
    team_hint = row.get("main_team") or ""
    queries = [
        f"{display} footballer",
        f"{display} {team_hint}".strip(),
        display,
    ]
    for lang in ("en", "he"):
        for q in queries:
            title = wiki_search_page(session, q, lang)
            if not title:
                continue
            img = wiki_lead_image_url(session, title, lang)
            if img:
                return img, f"{lang}:{title}"
    return None


def download_and_encode(session: requests.Session, url: str) -> str | None:
    try:
        resp = session.get(url, timeout=20)
        resp.raise_for_status()
        with Image.open(io.BytesIO(resp.content)) as img:
            img = img.convert("RGBA" if img.mode in ("RGBA", "LA", "P") else "RGB")
            img.thumbnail((TARGET_DIM, TARGET_DIM), Image.LANCZOS)
            buf = io.BytesIO()
            img.save(buf, format="WEBP", quality=WEBP_QUALITY, method=6)
            encoded = base64.b64encode(buf.getvalue()).decode("ascii")
        return f"data:image/webp;base64,{encoded}"
    except Exception as e:
        print(f"    download/encode failed: {e}")
        return None


def batches(items: list, size: int) -> Iterable[list]:
    for i in range(0, len(items), size):
        yield items[i : i + size]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    src = parser.add_mutually_exclusive_group(required=True)
    src.add_argument("--tsv", help="Path to a TSV file from the app's 'Still need a photo' panel")
    src.add_argument("--from-api", action="store_true", help="Pull the list live from the tracker")
    parser.add_argument("--api-url", required=True, help="Tracker API base URL")
    parser.add_argument("--password", default=None, help="APP_PASSWORD if the server has one set")
    parser.add_argument("--dry-run", action="store_true", help="Report matches; do not upload")
    parser.add_argument("--limit", type=int, default=0, help="Only process the first N players")
    args = parser.parse_args()

    session = requests.Session()
    session.headers.update({"User-Agent": UA})
    if args.password:
        print("Logging in…")
        login(session, args.api_url, args.password)

    if args.from_api:
        print("Fetching the still-needs-a-photo list from the tracker…")
        rows = fetch_targets_from_api(session, args.api_url)
    else:
        rows = parse_tsv(Path(args.tsv))
    if args.limit and args.limit > 0:
        rows = rows[: args.limit]
    if not rows:
        print("Nothing to do — the list is empty.")
        return 0
    print(f"{len(rows)} player{'s' if len(rows) != 1 else ''} to look up.")

    found: list[dict] = []
    misses: list[dict] = []
    for i, row in enumerate(rows, start=1):
        display = row.get("full_name") or row["name"]
        print(f"[{i}/{len(rows)}] fm_id={row['fm_id']} · {display}")
        hit = find_wiki_photo(session, row)
        if not hit:
            misses.append(row)
            print("    no Wikipedia page / no lead image")
            continue
        img_url, page = hit
        print(f"    match: {page}")
        data_url = download_and_encode(session, img_url)
        if not data_url:
            misses.append(row)
            continue
        found.append({"fm_id": row["fm_id"], "photo_data_url": data_url, "_display": display, "_page": page})
        # Wikipedia asks for a modest crawl rate.
        time.sleep(0.4)

    print("")
    print(f"Found {len(found)} / {len(rows)} via Wikipedia.")

    if args.dry_run:
        for r in found:
            print(f"  would upload fm_id={r['fm_id']} ({r['_display']}) from {r['_page']}")
        for r in misses:
            print(f"  miss: fm_id={r['fm_id']} · {r.get('full_name') or r['name']}")
        return 0

    if not found:
        print("Nothing to upload.")
        return 1

    print("Uploading in batches…")
    imported = 0
    kept = 0
    unmapped: list[int] = []
    failed: list[dict] = []
    for i, batch in enumerate(batches(found, BATCH_SIZE), start=1):
        payload = [{"fm_id": r["fm_id"], "photo_data_url": r["photo_data_url"]} for r in batch]
        resp = session.post(
            f"{args.api_url.rstrip('/')}/api/admin/import-photos-by-fm-id",
            json={"photos": payload},
            timeout=60,
        )
        if not resp.ok:
            print(f"  batch {i} failed: HTTP {resp.status_code} — {resp.text[:200]}")
            continue
        result = resp.json()
        imported += len(result.get("imported", []))
        kept += len(result.get("skipped_existing", []))
        unmapped.extend(result.get("unmapped", []))
        failed.extend(result.get("failed", []))
        print(
            f"  batch {i}: +{len(result.get('imported', []))} imported, "
            f"~{len(result.get('skipped_existing', []))} kept, "
            f"?{len(result.get('unmapped', []))} unmapped, "
            f"!{len(result.get('failed', []))} failed"
        )
        time.sleep(0.15)

    print("")
    print(f"Done — uploaded {imported} photos, kept {kept} existing, {len(failed)} failed.")
    if misses:
        print("")
        print(f"{len(misses)} player{'s' if len(misses) != 1 else ''} without a Wikipedia hit:")
        for r in misses:
            print(f"  fm_id={r['fm_id']}: {r.get('full_name') or r['name']}")
        print("Add these manually from the Edit Player sheet's Photo panel, or via a facepack.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

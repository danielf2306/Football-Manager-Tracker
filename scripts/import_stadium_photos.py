#!/usr/bin/env python3
"""
import_stadium_photos.py — Fill in stadium photos from a CSV of Wikimedia
Commons links.

Why: the app ships a catalogue of ~480 grounds. Adding a photo to each by
hand through the stadium sheet is not a plan. The workflow this supports:

    1. Export the ground list (this script, --export-list) or take it from
       the repo.
    2. Hand that list to an LLM with web search and ask it for one Wikimedia
       Commons image per ground, plus the licence and attribution. The
       prompt to use is in docs/stadium-photo-sourcing.md.
    3. Feed the CSV it returns back here.

The server only ever fetches from Wikimedia, and rebuilds every request from
the Commons file name, so a stray URL in the CSV is refused rather than
followed.

Prerequisites:
    Python 3.10+ and requests: `pip install requests`

Usage:
    # See what's still missing a photo
    python scripts/import_stadium_photos.py \
        --api-url https://your-app.onrender.com --export-list gaps.csv

    # Import the CSV an LLM produced
    python scripts/import_stadium_photos.py \
        --api-url https://your-app.onrender.com --csv photos.csv

    # Check it over without writing anything
    python scripts/import_stadium_photos.py --csv photos.csv --dry-run

The CSV needs a `stadium` column and an `image_url` column. `license`,
`attribution` and `credit` are optional — when present they become the
photo's caption, which is what keeps a CC BY-SA image credited on the page.
Rows whose image_url is empty or "NOT FOUND" are reported as gaps, not
errors.
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
import time
from pathlib import Path

try:
    import requests  # type: ignore
except ImportError:
    sys.exit("Please install the 'requests' package: pip install requests")

BATCH_SIZE = 40          # server caps a request at 50
PAUSE_BETWEEN_BATCHES = 2.0   # be polite: each item hits Wikimedia


def login(session: requests.Session, api_url: str, password: str) -> None:
    """Attach a signed session cookie when APP_PASSWORD is set on the server."""
    resp = session.post(
        f"{api_url.rstrip('/')}/api/auth/login",
        json={"password": password},
        timeout=15,
    )
    resp.raise_for_status()


def fetch_missing(session: requests.Session, api_url: str, save_id: str | None) -> list[dict]:
    params = {"saveId": save_id} if save_id else {}
    resp = session.get(
        f"{api_url.rstrip('/')}/api/stadiums/images/missing",
        params=params,
        timeout=60,
    )
    resp.raise_for_status()
    return resp.json().get("missing", [])


def read_rows(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8-sig") as fh:
        reader = csv.DictReader(fh)
        if not reader.fieldnames:
            sys.exit(f"{path} has no header row")
        lowered = {(f or "").strip().lower() for f in reader.fieldnames}
        if "stadium" not in lowered:
            sys.exit(f"{path} needs a 'stadium' column (found: {', '.join(reader.fieldnames)})")
        rows = []
        for raw in reader:
            row = {(k or "").strip().lower(): (v or "").strip() for k, v in raw.items()}
            if row.get("stadium"):
                rows.append(row)
        return rows


def main() -> None:
    parser = argparse.ArgumentParser(description="Import stadium photos from a CSV of Wikimedia links.")
    parser.add_argument("--api-url", default="http://localhost:3000", help="Base URL of the running app")
    parser.add_argument("--password", default=None, help="APP_PASSWORD if the server has one set")
    parser.add_argument("--csv", type=Path, default=None, help="CSV of stadium,image_url[,license,attribution,credit]")
    parser.add_argument("--export-list", type=Path, default=None, help="Write the grounds still missing a photo to this CSV and exit")
    parser.add_argument("--save-id", default=None, help="Limit to grounds played at in this save")
    parser.add_argument("--overwrite", action="store_true", help="Replace photos that are already set")
    parser.add_argument("--dry-run", action="store_true", help="Fetch and validate, but write nothing")
    args = parser.parse_args()

    if not args.csv and not args.export_list:
        parser.error("give --csv to import, or --export-list to see what's missing")

    session = requests.Session()
    session.headers.update({"User-Agent": "FM-Stadium-Photo-Importer/1.0"})
    if args.password:
        print("Logging in…")
        login(session, args.api_url, args.password)

    if args.export_list:
        missing = fetch_missing(session, args.api_url, args.save_id)
        with args.export_list.open("w", newline="", encoding="utf-8") as fh:
            writer = csv.writer(fh)
            writer.writerow(["stadium", "city", "country", "capacity", "home_club", "image_url", "license", "attribution", "notes"])
            for m in missing:
                writer.writerow([m.get("stadium", ""), m.get("city") or "", m.get("country") or "",
                                 m.get("capacity") or "", m.get("team_name") or "", "", "", "", ""])
        print(f"{len(missing)} ground(s) still missing a photo → {args.export_list}")
        if not args.csv:
            return

    rows = read_rows(args.csv)
    print(f"{len(rows)} row(s) in {args.csv}")

    payload_rows = []
    gaps = []
    for row in rows:
        url = row.get("image_url", "")
        if not url or url.upper() == "NOT FOUND":
            gaps.append(row)
            continue
        payload_rows.append({
            "stadium": row["stadium"],
            "image_url": url,
            "license": row.get("license", ""),
            "attribution": row.get("attribution", ""),
            "credit": row.get("credit", ""),
        })

    imported = skipped = failed = 0
    failures: list[dict] = []
    unknown: list[str] = []

    for start in range(0, len(payload_rows), BATCH_SIZE):
        batch = payload_rows[start:start + BATCH_SIZE]
        n = start // BATCH_SIZE + 1
        total = (len(payload_rows) + BATCH_SIZE - 1) // BATCH_SIZE
        print(f"  batch {n}/{total} ({len(batch)} grounds)…", end=" ", flush=True)
        resp = session.post(
            f"{args.api_url.rstrip('/')}/api/stadiums/images/import",
            json={"items": batch, "overwrite": args.overwrite, "dryRun": args.dry_run},
            timeout=300,
        )
        if resp.status_code != 200:
            print(f"HTTP {resp.status_code}: {resp.text[:200]}")
            failed += len(batch)
            continue
        body = resp.json()
        imported += body.get("importedCount", 0)
        skipped += body.get("skippedCount", 0)
        failed += body.get("failedCount", 0)
        failures.extend(body.get("failed", []))
        unknown.extend(i["stadium"] for i in body.get("imported", []) if i.get("unknownStadium"))
        print(f"{body.get('importedCount', 0)} in, {body.get('skippedCount', 0)} skipped, {body.get('failedCount', 0)} failed")
        if start + BATCH_SIZE < len(payload_rows):
            time.sleep(PAUSE_BETWEEN_BATCHES)

    print()
    print(f"{'Would import' if args.dry_run else 'Imported'}: {imported}")
    print(f"Skipped (already had a photo, or no link): {skipped}")
    print(f"Failed: {failed}")
    if gaps:
        print(f"No link supplied for {len(gaps)}: " + ", ".join(g["stadium"] for g in gaps[:10])
              + (" …" if len(gaps) > 10 else ""))
    if unknown:
        print(f"\nNot in the ground catalogue — check for a typo, these will not show anywhere:")
        for name in unknown:
            print(f"  - {name}")
    if failures:
        print("\nFailures:")
        for f in failures:
            print(f"  - {f.get('stadium')}: {f.get('reason')}")


if __name__ == "__main__":
    main()

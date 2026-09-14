#!/usr/bin/env python3
"""
upload_facepack.py — Upload only the facepack files that match players
in your FM Stats Tracker save.

Why: a full FM facepack is often 10-15 GB. You don't want to upload the
whole thing. This script asks the app which Unique IDs it still needs a
photo for, then scans a local folder for just those `<UID>.png` files,
downsizes each to 128 px WEBP, and posts them in batches.

Prerequisites:
    - Run "Step 1 — FM ID mapping" in the app first, so the tracker
      already knows which fm_id each player has. Without that, there is
      no target list.
    - Python 3.10+ and Pillow: `pip install Pillow requests`.

Usage:
    python scripts/upload_facepack.py \\
        --facepack-dir "/path/to/facepack" \\
        --api-url https://your-app.onrender.com \\
        [--password APP_PASSWORD]

    # Local dev:
    python scripts/upload_facepack.py \\
        --facepack-dir "$HOME/facepack" \\
        --api-url http://localhost:3000

The script:
    1. GETs /api/admin/facepack-targets → list of {fm_id, name}
    2. For each UID, checks --facepack-dir for `<UID>.png` (or .jpg /
       .jpeg / .webp / .gif), recursively.
    3. Downsizes to 128 px WEBP (Pillow), encodes base64 data URL.
    4. POSTs to /api/admin/import-photos-by-fm-id in batches of 30.
    5. Prints a report — how many uploaded, how many missing.

Missing UIDs are the players you'll want to add a photo for manually,
via the Edit Player sheet's Photo panel.
"""

from __future__ import annotations

import argparse
import base64
import io
import json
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


BATCH_SIZE = 30
IMAGE_EXTENSIONS = (".png", ".jpg", ".jpeg", ".webp", ".gif")
TARGET_DIM = 128
WEBP_QUALITY = 82


def login(session: requests.Session, api_url: str, password: str) -> None:
    """Attach a signed session cookie when APP_PASSWORD is set on the server."""
    resp = session.post(
        f"{api_url.rstrip('/')}/api/auth/login",
        json={"password": password},
        timeout=15,
    )
    resp.raise_for_status()


def fetch_targets(session: requests.Session, api_url: str) -> list[dict]:
    resp = session.get(
        f"{api_url.rstrip('/')}/api/admin/facepack-targets",
        timeout=30,
    )
    resp.raise_for_status()
    payload = resp.json()
    return payload.get("targets", [])


def find_facepack_files(root: Path, fm_ids: Iterable[int]) -> dict[int, Path]:
    """Walk the facepack tree and index files by numeric stem. Case-insensitive
    extension match, recursive so a facepack organised into subfolders still
    works. Later duplicates are ignored — first match wins."""
    wanted = {int(fm_id) for fm_id in fm_ids}
    found: dict[int, Path] = {}
    total_scanned = 0
    for path in root.rglob("*"):
        if not path.is_file():
            continue
        total_scanned += 1
        if path.suffix.lower() not in IMAGE_EXTENSIONS:
            continue
        # Accept plain "<UID>" and the "face_<UID>" / "player_<UID>"
        # naming schemes some facepacks use.
        stem = path.stem
        if stem.isdigit():
            fm_id = int(stem)
        elif stem.startswith(("face_", "player_")):
            digits = stem.split("_", 1)[1]
            if not digits.isdigit():
                continue
            fm_id = int(digits)
        else:
            continue
        if fm_id in wanted and fm_id not in found:
            found[fm_id] = path
        if len(found) == len(wanted):
            break
    print(f"  scanned {total_scanned} files; matched {len(found)}/{len(wanted)}")
    return found


def downsize_to_webp_dataurl(image_path: Path) -> str:
    with Image.open(image_path) as img:
        img = img.convert("RGBA" if img.mode in ("RGBA", "LA", "P") else "RGB")
        img.thumbnail((TARGET_DIM, TARGET_DIM), Image.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format="WEBP", quality=WEBP_QUALITY, method=6)
        encoded = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/webp;base64,{encoded}"


def batches(items: list, size: int):
    for i in range(0, len(items), size):
        yield items[i : i + size]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--facepack-dir", required=True, help="Path to your facepack root folder")
    parser.add_argument("--api-url", required=True, help="Tracker API base URL, e.g. http://localhost:3000")
    parser.add_argument("--password", default=None, help="APP_PASSWORD if the server has one set")
    parser.add_argument("--dry-run", action="store_true", help="Only report matches; do not upload")
    args = parser.parse_args()

    facepack_root = Path(args.facepack_dir).expanduser().resolve()
    if not facepack_root.is_dir():
        sys.exit(f"Facepack directory not found: {facepack_root}")

    session = requests.Session()
    session.headers.update({"User-Agent": "FM-Facepack-Uploader/1.0"})
    if args.password:
        print("Logging in…")
        login(session, args.api_url, args.password)

    print("Fetching target list from the app…")
    targets = fetch_targets(session, args.api_url)
    if not targets:
        print("Nothing to do — every mapped player already has a photo.")
        return 0
    print(f"  {len(targets)} players need a photo.")

    print(f"Scanning {facepack_root} for matching files…")
    files = find_facepack_files(facepack_root, [t["fm_id"] for t in targets])
    if not files:
        print("No matching files found under that folder.")
        return 1

    missing = [t for t in targets if t["fm_id"] not in files]

    if args.dry_run:
        print(f"[dry-run] would upload {len(files)} photos.")
        if missing:
            print(f"[dry-run] {len(missing)} players without a facepack file:")
            for t in missing[:20]:
                label = t.get("full_name") or t["name"]
                print(f"  - fm_id={t['fm_id']}: {label}")
            if len(missing) > 20:
                print(f"  … and {len(missing) - 20} more.")
        return 0

    print("Encoding and uploading…")
    payload: list[dict] = []
    for fm_id, path in files.items():
        try:
            data_url = downsize_to_webp_dataurl(path)
            payload.append({"fm_id": fm_id, "photo_data_url": data_url})
        except Exception as err:
            print(f"  skip fm_id={fm_id} ({path.name}): {err}")

    imported = 0
    kept = 0
    failed: list[dict] = []
    for i, batch in enumerate(batches(payload, BATCH_SIZE), start=1):
        resp = session.post(
            f"{args.api_url.rstrip('/')}/api/admin/import-photos-by-fm-id",
            json={"photos": batch},
            timeout=60,
        )
        if not resp.ok:
            print(f"  batch {i} failed: HTTP {resp.status_code} — {resp.text[:200]}")
            continue
        result = resp.json()
        imported += len(result.get("imported", []))
        kept += len(result.get("skipped_existing", []))
        failed.extend(result.get("failed", []))
        print(
            f"  batch {i}: "
            f"+{len(result.get('imported', []))} imported, "
            f"~{len(result.get('skipped_existing', []))} kept, "
            f"?{len(result.get('unmapped', []))} unmapped, "
            f"!{len(result.get('failed', []))} failed"
        )
        time.sleep(0.15)

    print("")
    print(f"Done — uploaded {imported} photos, kept {kept} existing, {len(failed)} failed.")
    if missing:
        print(f"{len(missing)} tracker players still need a photo (no matching file):")
        for t in missing:
            label = t.get("full_name") or t["name"]
            print(f"  fm_id={t['fm_id']}: {label}")
        print("Add these manually via the Edit Player sheet's Photo panel.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

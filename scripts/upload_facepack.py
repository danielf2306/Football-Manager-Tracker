#!/usr/bin/env python3
"""
upload_facepack.py — Upload only the facepack files that match players
in your FM Stats Tracker save.

Why: a full FM facepack is often 10-15 GB. You don't want to upload the
whole thing. This script asks the app which Unique IDs it still needs a
photo for, then scans a local folder for just those `<UID>.png` files,
downsizes each to 96 px WEBP, and posts them in batches.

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
    2. For each UID, looks under --facepack-dir (recursively; repeat the
       flag for several folders) for `<UID>.png`, `face_<UID>.png`, a club
       pack's `mhfc_face_<UID>.png`, or whatever a config.xml maps to
       graphics/pictures/person/<UID>/portrait (.png / .jpg / .webp / .gif).
    3. Downsizes to 96 px WEBP (Pillow), encodes base64 data URL.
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


BATCH_SIZE = 30
IMAGE_EXTENSIONS = (".png", ".jpg", ".jpeg", ".webp", ".gif")
TARGET_DIM = 96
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


# Folders that never hold portraits: kits / logos / trophies / iconfaces as a
# word of the name ("kits", "Logos TCM26", "sortitoutsi Standard Kits" …).
SKIP_DIR_RE = re.compile(
    r"(^|[\s_\-])(kits?|logos?|trophies|iconfaces|icons?)([\s_\-]|$)", re.IGNORECASE
)
# A Windows copy, "2000350338 (1)".
COPY_SUFFIX_RE = re.compile(r"\s*\(\d+\)$")
# "face_<id>", "player_<id>", and any club prefix before them: "mhfc_face_<id>".
NAME_ID_RE = re.compile(r"(?:^|[_\-\s])(?:face|player)[_\-](\d+)$", re.IGNORECASE)
CONFIG_RECORD_RE = re.compile(
    r'<record\s+from\s*=\s*"([^"]+)"\s+to\s*=\s*"([^"]+)"', re.IGNORECASE
)
PORTRAIT_RE = re.compile(r"pictures/person/(\d+)/portrait\s*$", re.IGNORECASE)


def fm_id_from_name(stem: str) -> int | None:
    stem = COPY_SUFFIX_RE.sub("", stem).strip()
    if stem.isdigit():
        return int(stem)
    m = NAME_ID_RE.search(stem)
    return int(m.group(1)) if m else None


def _skipped(path: Path, root: Path) -> bool:
    try:
        rel = path.parent.relative_to(root)
    except ValueError:
        return False
    return any(SKIP_DIR_RE.search(part) for part in rel.parts)


def find_facepack_files(roots: list[Path], fm_ids: Iterable[int]) -> dict[int, Path]:
    """Find each wanted player's portrait under the given folders.

    Two kinds of pack: the classic one (files named by FM id, or
    face_<id> / player_<id>), and club packs (MHFC_FM26, HBS_FM26 …) whose
    files carry a prefix ("mhfc_face_<id>.png") and come with a config.xml
    mapping each to graphics/pictures/person/<id>/portrait. A config.xml is
    read first and wins; its records pointing anywhere else (logos, kits,
    icon faces) mark those files as not-a-portrait, so scanning the whole
    graphics folder never takes a club logo for a face. First match wins."""
    wanted = {int(fm_id) for fm_id in fm_ids}
    found: dict[int, Path] = {}
    not_portrait: set[str] = set()
    copies: dict[int, Path] = {}
    total_scanned = 0
    from_config = 0
    for root in roots:
        print(f"Scanning {root} for matching files…")
        # 1) config.xml records (regex, not an XML parser: hand-edited
        #    configs are often not valid XML).
        for cfg in root.rglob("*"):
            if cfg.name.lower() != "config.xml" or not cfg.is_file() or _skipped(cfg, root):
                continue
            try:
                text = cfg.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            for src, dest in CONFIG_RECORD_RE.findall(text):
                base = cfg.parent / src.strip()
                m = PORTRAIT_RE.search(dest.strip())
                if not m:
                    not_portrait.add(str(base).lower())
                    continue
                fm_id = int(m.group(1))
                if fm_id not in wanted or fm_id in found:
                    continue
                for ext in IMAGE_EXTENSIONS:
                    candidate = base.with_name(base.name + ext)
                    if candidate.is_file():
                        found[fm_id] = candidate
                        from_config += 1
                        break
        # 2) Every image by its file name.
        for path in root.rglob("*"):
            if not path.is_file() or path.suffix.lower() not in IMAGE_EXTENSIONS:
                continue
            total_scanned += 1
            if str(path.with_suffix("")).lower() in not_portrait or _skipped(path, root):
                continue
            fm_id = fm_id_from_name(path.stem)
            if fm_id is None or fm_id not in wanted or fm_id in found:
                continue
            # "<id> (1).png" is kept aside: the original, if there is one, wins.
            if COPY_SUFFIX_RE.search(path.stem):
                copies.setdefault(fm_id, path)
            else:
                found[fm_id] = path
    for fm_id, path in copies.items():
        found.setdefault(fm_id, path)
    print(
        f"  scanned {total_scanned} files; matched {len(found)}/{len(wanted)}"
        f" ({from_config} through a config.xml)"
    )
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
    parser.add_argument(
        "--facepack-dir",
        required=True,
        action="append",
        help="Facepack folder (repeatable). FM's graphics folder covers faces and the club packs beside it",
    )
    parser.add_argument("--api-url", required=True, help="Tracker API base URL, e.g. http://localhost:3000")
    parser.add_argument("--password", default=None, help="APP_PASSWORD if the server has one set")
    parser.add_argument("--dry-run", action="store_true", help="Only report matches; do not upload")
    args = parser.parse_args()

    facepack_roots = [Path(d).expanduser().resolve() for d in args.facepack_dir]
    for root in facepack_roots:
        if not root.is_dir():
            sys.exit(f"Facepack directory not found: {root}")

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

    files = find_facepack_files(facepack_roots, [t["fm_id"] for t in targets])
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

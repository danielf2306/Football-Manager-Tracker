# Import stadium photos — LLM prompt + bulk import

The app ships a catalogue of ~480 grounds (`STADIUMS_SEED` in `src/db.ts`).

## The automatic path (nothing to do)

Most grounds fill themselves in. `src/stadiumPhotoImporter.ts` runs 45 s after
boot and walks `src/wikipediaStadiums.ts` — a curated stadium → Wikipedia
*article* map — asking the Wikipedia API for each article's lead image. Same
mechanism as the team crests (`crestImporter.ts`), with three differences:
the thumbnail is 1280 px rather than 256, only freely licensed images are
taken (these are photographs we re-host and show large, not fair-use logos),
and every imported photo is credited `Wikipedia · <article>` so a mapping that
points at the wrong building is visible on the page rather than silently wrong.

It is idempotent and never overwrites — a ground that already has a photo,
including one you uploaded, is skipped. Re-run it on demand at
`/api/admin/import-stadium-photos-wikipedia` (GET works, so a phone browser
will do).

A ground that isn't in the map is left alone rather than guessed at. The two
manual paths below are for those.

## The manual paths

If a ground has no photo after the automatic pass:

0. Try the Photo panel on the stadium page, or the bulk file picker in
   Settings → Import from FM, if you already have images.
1. Export the grounds that still need a photo.
2. Feed that list to an LLM with web search, using the prompt below.
3. Feed the CSV it returns to `scripts/import_stadium_photos.py`.
4. Whatever comes back `NOT FOUND` is your gap list — search those again, or
   add them by hand in the app.

Photos are stored as base-64 data URLs in `stadium_images.image_data_url`
(cap 600 KB) and served as real image bytes by
`GET /api/stadiums/by-name/:name/image`.

## Why only Wikimedia

The import endpoint fetches URLs that came from outside the app, which is an
SSRF hole unless it is fenced in. So:

- Every candidate URL is reduced to a Commons **file name**, and the request
  is rebuilt from scratch against `commons.wikimedia.org`. A pasted URL is
  never used verbatim, so a link to an internal host can't be smuggled
  through — and neither can a redirect, because every hop is re-checked
  against the allowlist (`commons.wikimedia.org`, `upload.wikimedia.org`).
- Commons does the resizing, via `Special:FilePath?width=…`, stepping down
  1280 → 1024 → 800 → 640 until the encoded result fits the cap. There is no
  image library on the server, so this is what keeps a 12 MP photo storable.
- Downloads are capped and time-limited.

Wikimedia is also the practical choice on licensing: the images are freely
licensed, and the `license` / `attribution` columns below become the photo's
caption, which is what keeps a CC BY-SA image credited on the page.

## Step 1 — export the gap list

```bash
# Grounds you've actually played at in one save (usually 10-40)
python scripts/import_stadium_photos.py \
    --api-url https://<your-app-url> --save-id 1 --export-list gaps.csv

# Or the whole catalogue
python scripts/import_stadium_photos.py \
    --api-url https://<your-app-url> --export-list gaps.csv
```

Add `--password <APP_PASSWORD>` if the server has one set.

The CSV comes out with the columns the prompt expects, `image_url` blank.

## Step 2 — the prompt

Paste this into Claude or Gemini **with web search enabled**, and attach
`gaps.csv` (or paste a batch of its rows).

> Work in batches of 25–40 grounds. A single request for hundreds will be
> truncated, or the model will start inventing URLs.

---

I'm attaching a list of football stadiums (columns: stadium, city, country,
capacity, home_club). For each row, find ONE photograph of the stadium.

Rules — follow these exactly:

1. Use Wikimedia Commons as the source. It is freely licensed and is the only
   source my importer will accept. Prefer an exterior or a wide interior shot
   that shows the ground clearly.

2. Give me the direct image file URL, not the description page. It must end in
   `.jpg` / `.jpeg` / `.png` / `.webp` and look like
   `https://upload.wikimedia.org/wikipedia/commons/.../Name.jpg`, not
   `https://commons.wikimedia.org/wiki/File:Name.jpg`.
   (A `File:` page URL or a bare `File:Name.jpg` is also accepted, but the
   direct URL is the one you should verify.)

3. VERIFY each URL actually resolves to an image before giving it to me. Do
   not construct or guess a URL from a filename pattern — a plausible-looking
   URL that 404s is worse than no answer.

4. If you cannot find a verified photo for a stadium, put the image_url cell
   as exactly: NOT FOUND
   Do not substitute a photo of a different ground, the club's crest, a
   generic stock stadium image, or an AI-generated picture. An honest
   NOT FOUND is what I need — those become my gap list.

5. Watch for these traps:
   - Several grounds share a name across countries or cities (multiple
     "Municipal Stadium", "City Stadium", "National Stadium"). Match on the
     city and home_club columns, not the name alone.
   - Some grounds have been renamed or rebuilt. The capacity column tells you
     which era I mean — pick a photo of the current ground.
   - Israeli grounds are often listed under a transliterated or Hebrew name;
     use home_club to confirm you have the right one.

6. Return CSV with exactly these columns and nothing around it:

   ```
   stadium,city,country,image_url,license,attribution,notes
   ```

   - `license`: e.g. "CC BY-SA 4.0", "Public domain"
   - `attribution`: the photographer/author credit the licence requires
   - `notes`: anything I should know (e.g. "ground renamed in 2023")

Do not summarise, and do not add commentary before or after the CSV.

---

## Step 3 — import

Keep the `stadium` values exactly as they came out of the export — they are
the key the photo is stored under. The importer flags any name it doesn't
recognise rather than silently storing a photo nothing will display.

```bash
# Check it over first — fetches and validates, writes nothing
python scripts/import_stadium_photos.py \
    --api-url https://<your-app-url> --csv photos.csv --dry-run

# Then for real
python scripts/import_stadium_photos.py \
    --api-url https://<your-app-url> --csv photos.csv
```

Re-running is safe: grounds that already have a photo are skipped unless you
pass `--overwrite`. Rows with no link, or `NOT FOUND`, are reported as gaps
rather than failures.

## Step 4 — the gaps

Re-export the list after importing to see what's left:

```bash
python scripts/import_stadium_photos.py \
    --api-url https://<your-app-url> --export-list still-missing.csv
```

For grounds with no free photo anywhere, add one by hand: open the stadium
page, **Edit** → **Photo** → **Upload photo**. That path takes any image file
and compresses it in the browser, so it isn't limited to Wikimedia.

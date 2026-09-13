# Import team crests — LLM prompt

Use this in Claude web (with web search enabled) or Gemini to gather crests
for every team stored in this save. The DB stores crests as base-64 data
URLs (schema: `team_logos.logo_data_url`, cap 300 KB) and pushes them via
`PUT /api/teams/:teamName/logo`, so the workflow is:

1. Export the team names you want crests for.
2. Feed them to the LLM using the prompt below.
3. Take the JSON it returns and either upload each crest through the
   **Edit crest** sheet in the app, or POST them via the API with a small
   loop (see the end of this file).

## Step 1 — export the team names

Any of these works (they all query the DB behind the auth cookie your
browser holds — no separate token needed):

```bash
# Every team we have colours or short-names for + every opponent that
# has ever appeared in a match. Sorted, deduped.
curl -s https://<your-app-url>/api/team-colors        | jq -r '.overrides[].team_name'   >> teams.txt
curl -s https://<your-app-url>/api/team-short-names   | jq -r '.overrides[].team_name'   >> teams.txt
curl -s https://<your-app-url>/api/team-display-names | jq -r '.overrides[].team_name'   >> teams.txt
# Opponents from every match — swap SAVE_ID for the numeric id.
curl -s "https://<your-app-url>/api/saves/SAVE_ID/stats" | jq -r '.matches[].opponent'   >> teams.txt
sort -u teams.txt -o teams.txt
```

Or simpler for a single save: open the **Matches** tab and scroll through
the list. The teams there are the ones you care about.

## Step 2 — the prompt

Paste this into Claude / Gemini and replace the team list at the bottom.

---

You are helping me collect official crest images for football clubs I
track in a personal Football Manager stats app. For every club in the
list below, do the following:

1. Identify the club. If a name is ambiguous (e.g. two clubs share a
   short name across countries), pick the one that plays in the league
   noted next to it, or the most well-known one if no league is given.
2. Find a **direct link** to the club's official crest as a PNG, JPEG,
   WEBP or SVG. Prefer, in this order:
   - Wikipedia / Wikimedia Commons file URL (they end in `.png`,
     `.svg`, or `.jpg` and are stable),
   - the club's official website,
   - the league's official website.
   Do NOT link to Google Image cache, Pinterest, or fan wikis.
3. The image should have a mostly transparent or plain background and
   be roughly square. If the only source is a wordmark, note that in
   `note` and still return the link.

Return one JSON object with a single `crests` array. Each entry:

```json
{
  "team_name": "<exact name I gave you, verbatim>",
  "logo_url": "<direct image URL, https:// only>",
  "source": "<'wikipedia' | 'official' | 'league' | 'other'>",
  "note": "<short note if the match is uncertain or the image is a wordmark; else omit>"
}
```

If you cannot find a confident match for a club, include the entry with
`"logo_url": null` and a `"note"` explaining why. Do not fabricate URLs.
Do not include entries for clubs that aren't in my list.

Return only the JSON — no prose around it.

Clubs to look up:

- Maccabi Haifa (Ligat Ha'Al, Israel)
- Bnei Sakhnin (Ligat Ha'Al, Israel)
- Maccabi Tel Aviv (Ligat Ha'Al, Israel)
- <paste the rest of your list here, one per line>

---

## Step 3 — turn URLs into stored crests

The `/api/teams/:teamName/logo` endpoint takes a **base-64 data URL**, not
a plain HTTP URL, and caps the string at 300 KB. So each URL from the LLM
needs to be downloaded, resized, and re-encoded. This bash snippet does
the whole loop on a Mac / Linux box that has `curl`, `jq`, `magick`
(ImageMagick 7) or `convert` (ImageMagick 6), and `base64`:

```bash
# crests.json is the file the LLM produced (the JSON object above).
jq -c '.crests[] | select(.logo_url)' crests.json | while read -r row; do
  name=$(echo "$row" | jq -r '.team_name')
  url=$(echo "$row"  | jq -r '.logo_url')
  echo "→ $name"

  # Download to a temp file
  ext=${url##*.}; ext=${ext%%\?*}
  tmp=$(mktemp --suffix=".${ext:-img}")
  curl -sSLf "$url" -o "$tmp" || { echo "  download failed"; continue; }

  # Resize to 128px, re-encode as WEBP (small, transparent-friendly).
  # Swap `magick` for `convert` on ImageMagick 6.
  out="${tmp}.webp"
  magick "$tmp" -background none -resize '128x128>' -strip -quality 82 "$out" \
    || { echo "  encode failed"; rm -f "$tmp"; continue; }

  # Base-64 encode as a data URL and PUT it.
  b64=$(base64 -w 0 "$out" 2>/dev/null || base64 "$out" | tr -d '\n')
  data="data:image/webp;base64,${b64}"

  curl -sS -X PUT "https://<your-app-url>/api/teams/$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$name")/logo" \
       -H 'Content-Type: application/json' \
       --cookie "fm_session=<paste your cookie value>" \
       --data "$(jq -nc --arg u "$data" '{logo_data_url:$u}')" \
    | jq -r '.team_name // .error'

  rm -f "$tmp" "$out"
done
```

Set `<your-app-url>` and the `fm_session` cookie value (grab it from
DevTools → Application → Cookies while you're logged in to the app). If
your app doesn't have `APP_PASSWORD` set, you can drop the `--cookie`
flag.

## Or: just upload them manually

If you only have a handful of clubs, the fastest path is to open the
**Team profile → Logo** panel for each one, drag the file in, save.
The client already resizes to 128 px WEBP before uploading, so you just
need the source image on disk.

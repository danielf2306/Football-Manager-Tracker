# PowerShell commands

Short reference for the utilities that live outside the app: the two
PowerShell scripts under `scripts/` and the direct API calls the
in-app **Player maintenance** panel wraps. All command examples use
the deployed instance at
`https://football-manager-tracker.onrender.com` — swap in
`http://localhost:3000` for local dev.

## Setup once per shell

If PowerShell refuses to run a downloaded script, one line fixes it
for the current window (nothing persists after you close it):

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
```

If a script downloaded from the browser is flagged as "not signed",
strip the browser's mark:

```powershell
Unblock-File -Path .\upload_facepack.ps1
Unblock-File -Path .\fetch_photos_from_wikipedia.ps1
```

## Log in (when APP_PASSWORD is set)

Both scripts do this internally when you pass `-Password`. The manual
version, kept here so ad-hoc `Invoke-RestMethod` calls into
`/api/admin/*` reuse the session cookie:

```powershell
$s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
Invoke-RestMethod `
  -Uri "https://football-manager-tracker.onrender.com/api/auth/login" `
  -Method Post `
  -Body (@{ password = "<APP_PASSWORD>" } | ConvertTo-Json) `
  -ContentType "application/json" `
  -WebSession $s
```

Every follow-up `Invoke-RestMethod` should pass `-WebSession $s`.

## Upload photos from a local facepack

Uses the `<fm_id>.png` filenames FM's facepacks ship with. The
script asks the app which fm_ids still need a photo, so a re-run
only touches whatever's still missing.

```powershell
cd C:\Users\USER\Downloads
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force

.\upload_facepack.ps1 `
  -FacepackDir "C:\Users\USER\OneDrive\Documents\Sports Interactive\Football Manager 26\graphics\faces" `
  -ApiUrl "https://football-manager-tracker.onrender.com" `
  -Password "<APP_PASSWORD>"
```

Add `-DryRun` at the end to see how many files match without
uploading anything.

## Grab remaining photos from Wikipedia

For players who are notable enough for a Wikipedia article but not
in your facepack. Same interface — `-FromApi` pulls the list live
from `/api/admin/players-missing-photo-with-fm-id`, or `-Tsv <path>`
uses a saved TSV.

```powershell
cd C:\Users\USER\Downloads
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force

.\fetch_photos_from_wikipedia.ps1 `
  -ApiUrl "https://football-manager-tracker.onrender.com" `
  -Password "<APP_PASSWORD>" `
  -FromApi -DryRun
```

Drop `-DryRun` for the real upload. Anyone the script doesn't find
prints at the bottom with their `fm_id` — those need Edit Player →
Photo panel manually.

## Upload competition trophies + logos from a graphics pack

Uploads the trophy photos (and, optionally, the badges) that live in
a Football Manager competitions graphics pack — for example the
sortitoutsi Trophies Megapack. The pack is expected to contain
`<fm_id>.png` files anywhere under the folder.

Before the script can match anything, each competition in the app
needs to know its FM ID: open **Settings → Data tools → "Competition
logos & trophies"**, and type the FM ID (a number, e.g. `12`) in the
`FM ID` field on every row you want the script to fill in. Rows with
no FM ID are silently skipped.

```powershell
cd C:\Users\USER\Downloads
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force

.\upload_competition_pack.ps1 `
  -TrophyDir "C:\Users\USER\OneDrive\Documents\Sports Interactive\Football Manager 26\graphics\sortitoutsi Trophies Megapack 2025.11" `
  -ApiUrl "https://football-manager-tracker.onrender.com" `
  -Password "<APP_PASSWORD>" `
  -DryRun
```

- `-DryRun` prints matches without uploading. Drop it for the real run.
- `-LogoDir <path>` uploads competition badges from a second pack in
  the same pass; omit it to only touch trophy images.
- By default, competitions that already have an image skip. Pass
  `-Overwrite` to replace them.

## Player maintenance (search / merge / conditional split)

There's an in-app UI for this now (FM Data Import sheet → Player
maintenance panel). These commands are the same admin endpoints,
kept here for the times you'd rather script it:

### Search by name substring

```powershell
Invoke-RestMethod `
  -Uri "https://football-manager-tracker.onrender.com/api/admin/lookup-players-by-name-like?q=halaili" `
  -WebSession $s | ConvertTo-Json -Depth 6
```

### Merge duplicate rows

```powershell
$body = @{
  keeperId    = 418
  duplicateId = 8124
  previewOnly = $true
} | ConvertTo-Json

Invoke-RestMethod `
  -Uri "https://football-manager-tracker.onrender.com/api/admin/player-merge" `
  -Method Post -Body $body -ContentType "application/json" -WebSession $s |
  ConvertTo-Json -Depth 6
```

Drop `previewOnly` for the real merge.

### Conditional split (move seasons of one player onto another)

```powershell
$body = @{
  sourceName     = "Khalaili"
  targetName     = "Iyad Khalaili"
  renameSourceTo = "Anan Khalaili"
  conditions     = @(
    @{ seasonNameLike = "25/26"; teamName = "Maccabi Haifa" }
  )
  previewOnly    = $true
} | ConvertTo-Json -Depth 5

Invoke-RestMethod `
  -Uri "https://football-manager-tracker.onrender.com/api/admin/player-split-conditional" `
  -Method Post -Body $body -ContentType "application/json" -WebSession $s |
  ConvertTo-Json -Depth 6
```

Drop `previewOnly` for the real split. `conditions[]` is
OR-combined, and `teamName` is optional.

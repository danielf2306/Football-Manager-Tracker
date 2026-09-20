<#
.SYNOPSIS
    Fetch missing-photo players from Wikipedia and upload their headshots
    to FM Stats Tracker. PowerShell equivalent of
    fetch_photos_from_wikipedia.py — no Python required, everything ships
    with Windows.

.DESCRIPTION
    For every player who still needs a photo (either read live from the
    tracker or from a saved TSV), the script:

      1. Searches Wikipedia — English first, then Hebrew — for the
         player's real name.
      2. If a page is found, pulls its lead image via the MediaWiki
         pageimages API.
      3. Downloads the thumbnail, downsizes to 128 px JPEG through
         System.Drawing, and posts to /api/admin/import-photos-by-fm-id
         in batches.

    Honest about misses — every fm_id Wikipedia couldn't cover is
    printed at the end so the manual hunt has a punch list. Nothing is
    guessed: no photo is uploaded unless the API actually returned a
    lead image for the matched page.

.PARAMETER ApiUrl
    Tracker API base URL, e.g. https://football-manager-tracker.onrender.com

.PARAMETER Password
    APP_PASSWORD if the server has one set. Omit otherwise.

.PARAMETER Tsv
    Optional path to a "still need a photo" TSV. Skip to pull the list
    live via -FromApi.

.PARAMETER FromApi
    If set, fetch the list of players who still need a photo directly
    from /api/admin/players-missing-photo-with-fm-id. Mutually
    exclusive with -Tsv.

.PARAMETER DryRun
    Report matches; do not upload anything.

.PARAMETER Limit
    Only process the first N rows (0 = all).

.EXAMPLE
    .\fetch_photos_from_wikipedia.ps1 -ApiUrl "https://…" -Password "…" -FromApi -DryRun

.EXAMPLE
    .\fetch_photos_from_wikipedia.ps1 -ApiUrl "https://…" -Password "…" -Tsv "still.tsv"
#>

param(
    [Parameter(Mandatory=$true)][string]$ApiUrl,
    [string]$Password,
    [string]$Tsv,
    [switch]$FromApi,
    [switch]$DryRun,
    [int]$Limit = 0
)

if (-not $Tsv -and -not $FromApi) {
    Write-Error "Pass either -Tsv <path> or -FromApi."
    exit 1
}
if ($Tsv -and $FromApi) {
    Write-Error "Pass EITHER -Tsv or -FromApi, not both."
    exit 1
}

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$ApiUrl = $ApiUrl.TrimEnd('/')
$UA = 'FM-Stats-Tracker-Photo-Fetcher-PS/1.0'
$Batch = 20
$Dim = 128
$Quality = 82
$ThumbPx = 300

$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$session.Headers = @{ 'User-Agent' = $UA }

if ($Password) {
    Write-Host "Logging in…"
    $loginBody = @{ password = $Password } | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri "$ApiUrl/api/auth/login" -Method Post -Body $loginBody `
        -ContentType 'application/json' -WebSession $session | Out-Null
}

function Get-Targets {
    if ($FromApi) {
        Write-Host "Fetching still-needs-a-photo list from the tracker…"
        $resp = Invoke-RestMethod -Uri "$ApiUrl/api/admin/players-missing-photo-with-fm-id?format=json" `
            -WebSession $session -TimeoutSec 30
        return @($resp.players)
    }
    if (-not (Test-Path -LiteralPath $Tsv)) {
        Write-Error "TSV not found: $Tsv"
        exit 1
    }
    $rows = @()
    $lines = Get-Content -LiteralPath $Tsv -Encoding UTF8
    # Detect a header row and skip it.
    $start = 0
    if ($lines.Count -gt 0 -and $lines[0] -match '^fm_id\t') { $start = 1 }
    for ($i = $start; $i -lt $lines.Count; $i++) {
        $parts = $lines[$i] -split "`t"
        if ($parts.Count -lt 2) { continue }
        $fmId = $null
        if (-not [Int64]::TryParse($parts[0], [ref]$fmId)) { continue }
        $rows += [pscustomobject]@{
            fm_id     = $fmId
            name      = $parts[1]
            full_name = if ($parts.Count -gt 2) { $parts[2] } else { '' }
            position  = if ($parts.Count -gt 3) { $parts[3] } else { '' }
            main_team = if ($parts.Count -gt 4) { $parts[4] } else { '' }
        }
    }
    return $rows
}

function Search-Wiki {
    param([string]$Query, [string]$Lang)
    if ([string]::IsNullOrWhiteSpace($Query)) { return $null }
    try {
        $resp = Invoke-RestMethod -Uri "https://$Lang.wikipedia.org/w/api.php" `
            -Method Get -TimeoutSec 15 `
            -Body @{ action = 'query'; list = 'search'; srsearch = $Query; srlimit = 1; format = 'json' }
        $hits = @($resp.query.search)
        if ($hits.Count -gt 0) { return $hits[0].title }
    } catch { }
    return $null
}

function Get-LeadImage {
    param([string]$Title, [string]$Lang)
    try {
        $resp = Invoke-RestMethod -Uri "https://$Lang.wikipedia.org/w/api.php" `
            -Method Get -TimeoutSec 15 `
            -Body @{ action = 'query'; titles = $Title; prop = 'pageimages';
                     piprop = 'thumbnail|original'; pithumbsize = $ThumbPx; format = 'json' }
        foreach ($p in $resp.query.pages.PSObject.Properties.Value) {
            if ($p.thumbnail -and $p.thumbnail.source) { return $p.thumbnail.source }
        }
    } catch { }
    return $null
}

function Find-Photo {
    param($Row)
    $display = if ($Row.full_name) { $Row.full_name } else { $Row.name }
    if (-not $display) { return $null }
    $team = if ($Row.main_team) { $Row.main_team } else { '' }
    $queries = @(
        "$display footballer",
        ("$display $team").Trim(),
        $display
    )
    foreach ($lang in @('en', 'he')) {
        foreach ($q in $queries) {
            $title = Search-Wiki -Query $q -Lang $lang
            if (-not $title) { continue }
            $img = Get-LeadImage -Title $title -Lang $lang
            if ($img) { return [pscustomobject]@{ url = $img; page = "${lang}:$title" } }
        }
    }
    return $null
}

$jpegEncoder = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() |
    Where-Object { $_.MimeType -eq 'image/jpeg' }
$encoderParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
$encoderParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter(
    [System.Drawing.Imaging.Encoder]::Quality, [long]$Quality)

function ConvertTo-DataUrl {
    param([string]$Url)
    try {
        $bytes = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 20 `
            -Headers @{ 'User-Agent' = $UA } | Select-Object -ExpandProperty Content
        $ms = New-Object System.IO.MemoryStream(,$bytes)
        $bitmap  = [System.Drawing.Bitmap]::FromStream($ms)
        try {
            $maxDim = [Math]::Max($bitmap.Width, $bitmap.Height)
            $scale = if ($maxDim -gt $Dim) { [double]$Dim / $maxDim } else { 1.0 }
            $w = [Math]::Max(1, [int]($bitmap.Width * $scale))
            $h = [Math]::Max(1, [int]($bitmap.Height * $scale))
            $resized = New-Object System.Drawing.Bitmap($w, $h)
            $g = [System.Drawing.Graphics]::FromImage($resized)
            $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
            $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $g.DrawImage($bitmap, 0, 0, $w, $h)
            $out = New-Object System.IO.MemoryStream
            $resized.Save($out, $jpegEncoder, $encoderParams)
            $b64 = [Convert]::ToBase64String($out.ToArray())
            return "data:image/jpeg;base64,$b64"
        } finally {
            if ($resized) { $resized.Dispose() }
            if ($g)       { $g.Dispose() }
            if ($bitmap)  { $bitmap.Dispose() }
            if ($out)     { $out.Dispose() }
            if ($ms)      { $ms.Dispose() }
        }
    } catch {
        Write-Host ("    download/encode failed: {0}" -f $_.Exception.Message)
        return $null
    }
}

$rows = @(Get-Targets)
if ($Limit -gt 0 -and $rows.Count -gt $Limit) { $rows = $rows[0..($Limit - 1)] }
if (-not $rows -or $rows.Count -eq 0) {
    Write-Host "Nothing to do — the list is empty."
    exit 0
}
Write-Host ("{0} player(s) to look up." -f $rows.Count)

$found = @()
$misses = @()
$i = 0
foreach ($row in $rows) {
    $i++
    $display = if ($row.full_name) { $row.full_name } else { $row.name }
    Write-Host ("[{0}/{1}] fm_id={2} · {3}" -f $i, $rows.Count, $row.fm_id, $display)
    $hit = Find-Photo -Row $row
    if (-not $hit) {
        Write-Host "    no Wikipedia page / no lead image"
        $misses += $row
        continue
    }
    Write-Host ("    match: {0}" -f $hit.page)
    $data = ConvertTo-DataUrl -Url $hit.url
    if (-not $data) {
        $misses += $row
        continue
    }
    $found += [pscustomobject]@{
        fm_id          = [int64]$row.fm_id
        photo_data_url = $data
        _display       = $display
        _page          = $hit.page
    }
    Start-Sleep -Milliseconds 400
}

Write-Host ""
Write-Host ("Found {0}/{1} via Wikipedia." -f $found.Count, $rows.Count)

if ($DryRun) {
    foreach ($f in $found) {
        Write-Host ("  would upload fm_id={0} ({1}) from {2}" -f $f.fm_id, $f._display, $f._page)
    }
    foreach ($m in $misses) {
        $lbl = if ($m.full_name) { $m.full_name } else { $m.name }
        Write-Host ("  miss: fm_id={0} · {1}" -f $m.fm_id, $lbl)
    }
    exit 0
}

if ($found.Count -eq 0) {
    Write-Host "Nothing to upload."
    exit 1
}

Write-Host "Uploading in batches…"
$imported = 0; $kept = 0; $unmapped = @(); $failed = @()
$batchNum = 0
for ($k = 0; $k -lt $found.Count; $k += $Batch) {
    $batchNum++
    $end = [Math]::Min($k + $Batch - 1, $found.Count - 1)
    $slice = @($found[$k..$end] | Select-Object fm_id, photo_data_url)
    $body = @{ photos = $slice } | ConvertTo-Json -Depth 6 -Compress
    try {
        $result = Invoke-RestMethod -Uri "$ApiUrl/api/admin/import-photos-by-fm-id" `
            -Method Post -Body $body -ContentType 'application/json' `
            -WebSession $session -TimeoutSec 60
        $imp = @($result.imported).Count
        $skp = @($result.skipped_existing).Count
        $unm = @($result.unmapped).Count
        $fld = @($result.failed).Count
        $imported += $imp; $kept += $skp
        $unmapped += @($result.unmapped)
        $failed   += @($result.failed)
        Write-Host ("  batch {0}: +{1} imported, ~{2} kept, ?{3} unmapped, !{4} failed" -f $batchNum, $imp, $skp, $unm, $fld)
    } catch {
        Write-Host ("  batch {0} failed: {1}" -f $batchNum, $_.Exception.Message)
    }
    Start-Sleep -Milliseconds 150
}

Write-Host ""
Write-Host ("Done — uploaded {0} photos, kept {1} existing, {2} failed." -f $imported, $kept, $failed.Count)
if ($misses.Count -gt 0) {
    Write-Host ""
    Write-Host ("{0} player(s) without a Wikipedia hit:" -f $misses.Count)
    foreach ($m in $misses) {
        $lbl = if ($m.full_name) { $m.full_name } else { $m.name }
        Write-Host ("  fm_id={0}: {1}" -f $m.fm_id, $lbl)
    }
    Write-Host "Add these manually from the Edit Player sheet's Photo panel."
}

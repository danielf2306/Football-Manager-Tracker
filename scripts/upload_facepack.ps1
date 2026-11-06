<#
.SYNOPSIS
    Upload only the facepack files that match players in your FM Stats
    Tracker save. PowerShell equivalent of upload_facepack.py -- no
    Python or extra packages required, everything ships with Windows.

.DESCRIPTION
    Asks the app which UIDs still need a photo, scans a local facepack
    folder recursively for just those files, resizes each to 96 px JPEG
    (System.Drawing), and posts them in batches to
    /api/admin/import-photos-by-fm-id.

    A photo is found either by its file name -- "<UID>.png",
    "face_<UID>.png", or with a club prefix, "mhfc_face_<UID>.png" -- or
    through the config.xml beside it (records pointing at
    graphics/pictures/person/<UID>/portrait). Kits, logos and the small
    icon faces are never taken for a portrait.

    Missing UIDs are printed at the end so you can add them by hand
    via the Edit Player sheet's Photo panel.

.PARAMETER FacepackDir
    Path to your facepack folder -- or several, comma-separated. The
    script recurses into every subfolder, so pointing at FM's "graphics"
    folder covers "faces" and the club packs beside it (MHFC_FM26,
    HBS_FM26, ...).

.PARAMETER ApiUrl
    Tracker API base URL, e.g. https://your-app.onrender.com

.PARAMETER Password
    APP_PASSWORD if you have one set on the server. Omit otherwise.

.PARAMETER DryRun
    Only report matches; do not upload.

.EXAMPLE
    .\upload_facepack.ps1 -FacepackDir "C:\FM\facepack\faces" -ApiUrl "https://foo.onrender.com" -DryRun

.EXAMPLE
    .\upload_facepack.ps1 -FacepackDir "C:\FM\graphics" -ApiUrl "https://foo.onrender.com" -Password "secret"

.EXAMPLE
    .\upload_facepack.ps1 -FacepackDir "C:\FM\graphics\faces", "C:\FM\graphics\MHFC_FM26" -ApiUrl "https://foo.onrender.com"
#>

param(
    [Parameter(Mandatory=$true)][string[]]$FacepackDir,
    [Parameter(Mandatory=$true)][string]$ApiUrl,
    [string]$Password,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$ApiUrl = $ApiUrl.TrimEnd('/')

$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession

if ($Password) {
    Write-Host "Logging in..."
    $loginBody = @{ password = $Password } | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri "$ApiUrl/api/auth/login" -Method Post -Body $loginBody `
        -ContentType 'application/json' -WebSession $session | Out-Null
}

Write-Host "Fetching target list from the app..."
$response = Invoke-RestMethod -Uri "$ApiUrl/api/admin/facepack-targets" -WebSession $session
$targets = @($response.targets)
if ($targets.Count -eq 0) {
    Write-Host "Nothing to do -- every mapped player already has a photo."
    exit 0
}
Write-Host ("  {0} players need a photo." -f $targets.Count)

$wanted = @{}
foreach ($t in $targets) { $wanted[[int64]$t.fm_id] = $t }

# ---------------------------------------------------------------------------
# Finding a player's photo. Facepacks come in two shapes:
#   * the classic pack: files named by FM id ("12093350.png"), or
#     "face_<id>" / "player_<id>";
#   * club packs (MHFC_FM26, HBS_FM26, ...): a prefix before it
#     ("mhfc_face_12093350.png") plus a config.xml that maps each file to
#     graphics/pictures/person/<id>/portrait.
# A folder's config.xml is read first and wins. Its records that point
# anywhere else (team logos, kits, the small person icons) mark those
# files as "not a portrait", so pointing at the whole graphics folder
# never takes a club logo or an icon for a player's face.
# ---------------------------------------------------------------------------
$imageExt = '^\.(png|jpe?g|webp|gif)$'
# Folders that never hold portraits -- skipped outright: a folder whose
# name has kits / logos / trophies / iconfaces as a word ("kits",
# "Logos TCM26", "sortitoutsi Standard Kits", "... Trophies Megapack").
$skipDir  = '(^|[\s_\-])(kits?|logos?|trophies|iconfaces|icons?)([\s_\-]|$)'

$found = @{}
$copies = @{}
$notPortrait = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
$scanned = 0
$fromConfig = 0

function Test-SkippedPath([string]$fullName, [string[]]$roots) {
    $dir = [System.IO.Path]::GetDirectoryName($fullName)
    foreach ($root in $roots) {
        if ($dir.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) {
            $rel = $dir.Substring($root.Length).Trim('\', '/')
            if (-not $rel) { return $false }
            foreach ($part in ($rel -split '[\\/]')) {
                if ($part -match $skipDir) { return $true }
            }
            return $false
        }
    }
    return $false
}

function Get-FmIdFromName([string]$stem) {
    # A Windows copy ("2000350338 (1)") reads as the original's id.
    $stem = ($stem -replace '\s*\(\d+\)$', '').Trim()
    if ($stem -match '^\d+$') { return [int64]$stem }
    # "face_<id>", "player_<id>", and any prefix before them:
    # "mhfc_face_<id>", "HBS_player_<id>" ...
    if ($stem -match '(?:^|[_\-\s])(?:face|player)[_\-](\d+)$') { return [int64]$Matches[1] }
    return $null
}

$roots = @()
foreach ($dir in $FacepackDir) {
    if (-not (Test-Path -LiteralPath $dir -PathType Container)) {
        Write-Error "Facepack directory not found: $dir"
        exit 1
    }
    $roots += (Resolve-Path -LiteralPath $dir).ProviderPath.TrimEnd('\', '/')
}

foreach ($root in $roots) {
    Write-Host "Scanning $root for matching files..."

    # 1) Every config.xml: portrait records name their file and its id.
    Get-ChildItem -LiteralPath $root -Recurse -File -Filter 'config.xml' -ErrorAction SilentlyContinue |
        Where-Object { -not (Test-SkippedPath $_.FullName $roots) } |
        ForEach-Object {
            $cfgDir = $_.DirectoryName
            $text = $null
            try { $text = [System.IO.File]::ReadAllText($_.FullName) } catch { return }
            # A regex over the text, not [xml]: hand-edited configs are often
            # not valid XML, and the record lines are all we need.
            $recs = [regex]::Matches($text, '<record\s+from\s*=\s*"([^"]+)"\s+to\s*=\s*"([^"]+)"', 'IgnoreCase')
            foreach ($r in $recs) {
                $from = $r.Groups[1].Value.Trim()
                $to   = $r.Groups[2].Value.Trim()
                # The record names its file without the extension.
                $base = Join-Path $cfgDir ($from -replace '/', '\')
                if ($to -match 'pictures/person/(\d+)/portrait\s*$') {
                    $fmId = [int64]$Matches[1]
                    # Only touch the disk for players the app still wants
                    # (a full facepack's config has 100k+ records).
                    if (-not $wanted.ContainsKey($fmId) -or $found.ContainsKey($fmId)) { continue }
                    foreach ($ext in '.png', '.jpg', '.jpeg', '.webp', '.gif') {
                        if (Test-Path -LiteralPath ($base + $ext) -PathType Leaf) {
                            $found[$fmId] = Get-Item -LiteralPath ($base + $ext)
                            $fromConfig++
                            break
                        }
                    }
                } else {
                    [void]$notPortrait.Add($base)
                }
            }
        }

    # 2) Every image by its file name -- for packs without a config.xml.
    Get-ChildItem -LiteralPath $root -Recurse -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Extension -match $imageExt } |
        ForEach-Object {
            $scanned++
            $noExt = Join-Path $_.DirectoryName $_.BaseName
            if ($notPortrait.Contains($noExt)) { return }
            if (Test-SkippedPath $_.FullName $roots) { return }
            $stem = [System.IO.Path]::GetFileNameWithoutExtension($_.Name)
            $fmId = Get-FmIdFromName $stem
            if ($null -eq $fmId -or -not $wanted.ContainsKey($fmId) -or $found.ContainsKey($fmId)) { return }
            # "<id> (1).png" is kept aside: the original, if there is one, wins.
            if ($stem -match '\(\d+\)\s*$') {
                if (-not $copies.ContainsKey($fmId)) { $copies[$fmId] = $_ }
            } else {
                $found[$fmId] = $_
            }
        }
}
foreach ($fmId in $copies.Keys) {
    if (-not $found.ContainsKey($fmId)) { $found[$fmId] = $copies[$fmId] }
}
Write-Host ("  scanned {0} files; matched {1}/{2} ({3} through a config.xml)" -f $scanned, $found.Count, $wanted.Count, $fromConfig)

$missing = @()
foreach ($fmId in $wanted.Keys) {
    if (-not $found.ContainsKey($fmId)) { $missing += $wanted[$fmId] }
}

if ($DryRun) {
    Write-Host ("[dry-run] would upload {0} photos." -f $found.Count)
    if ($missing.Count -gt 0) {
        Write-Host ("[dry-run] {0} players without a facepack file:" -f $missing.Count)
        $missing | Select-Object -First 20 | ForEach-Object {
            $label = if ($_.full_name) { $_.full_name } else { $_.name }
            Write-Host ("  - fm_id={0}: {1}" -f $_.fm_id, $label)
        }
        if ($missing.Count -gt 20) {
            Write-Host ("  ... and {0} more." -f ($missing.Count - 20))
        }
    }
    exit 0
}

Write-Host "Encoding and uploading..."
$payload = New-Object System.Collections.Generic.List[Object]

# JPEG encoder shared across all files.
$jpegEncoder = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() |
    Where-Object { $_.MimeType -eq 'image/jpeg' }
$encoderParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
$encoderParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter(
    [System.Drawing.Imaging.Encoder]::Quality, [long]82)

foreach ($fmId in $found.Keys) {
    $file = $found[$fmId]
    $bitmap = $null; $resized = $null; $graphics = $null; $ms = $null
    try {
        $bitmap = [System.Drawing.Bitmap]::FromFile($file.FullName)
        $maxDim = [Math]::Max($bitmap.Width, $bitmap.Height)
        $scale = if ($maxDim -gt 96) { 96.0 / $maxDim } else { 1.0 }
        $w = [Math]::Max(1, [int]($bitmap.Width * $scale))
        $h = [Math]::Max(1, [int]($bitmap.Height * $scale))
        $resized = New-Object System.Drawing.Bitmap($w, $h)
        $graphics = [System.Drawing.Graphics]::FromImage($resized)
        $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $graphics.DrawImage($bitmap, 0, 0, $w, $h)

        $ms = New-Object System.IO.MemoryStream
        $resized.Save($ms, $jpegEncoder, $encoderParams)
        $b64 = [Convert]::ToBase64String($ms.ToArray())
        $payload.Add(@{ fm_id = $fmId; photo_data_url = "data:image/jpeg;base64,$b64" })
    }
    catch {
        Write-Host ("  skip fm_id={0} ({1}): {2}" -f $fmId, $file.Name, $_.Exception.Message)
    }
    finally {
        if ($graphics) { $graphics.Dispose() }
        if ($resized)  { $resized.Dispose()  }
        if ($bitmap)   { $bitmap.Dispose()   }
        if ($ms)       { $ms.Dispose()       }
    }
}

$batchSize = 30
$imported  = 0
$kept      = 0
$failedTotal = 0
$batchNum  = 0

for ($i = 0; $i -lt $payload.Count; $i += $batchSize) {
    $batchNum++
    $end   = [Math]::Min($i + $batchSize - 1, $payload.Count - 1)
    $batch = $payload[$i..$end]
    $body  = @{ photos = $batch } | ConvertTo-Json -Depth 6 -Compress
    try {
        $result = Invoke-RestMethod -Uri "$ApiUrl/api/admin/import-photos-by-fm-id" `
            -Method Post -Body $body -ContentType 'application/json' `
            -WebSession $session -TimeoutSec 60
        $imp = @($result.imported).Count
        $skp = @($result.skipped_existing).Count
        $unm = @($result.unmapped).Count
        $fld = @($result.failed).Count
        $imported    += $imp
        $kept        += $skp
        $failedTotal += $fld
        Write-Host ("  batch {0}: +{1} imported, ~{2} kept, ?{3} unmapped, !{4} failed" -f $batchNum, $imp, $skp, $unm, $fld)
    }
    catch {
        Write-Host ("  batch {0} failed: {1}" -f $batchNum, $_.Exception.Message)
    }
    Start-Sleep -Milliseconds 150
}

Write-Host ""
Write-Host ("Done -- uploaded {0} photos, kept {1} existing, {2} failed." -f $imported, $kept, $failedTotal)
if ($missing.Count -gt 0) {
    Write-Host ("{0} tracker players still need a photo (no matching file):" -f $missing.Count)
    $missing | ForEach-Object {
        $label = if ($_.full_name) { $_.full_name } else { $_.name }
        Write-Host ("  fm_id={0}: {1}" -f $_.fm_id, $label)
    }
    Write-Host "Add these manually via the Edit Player sheet's Photo panel."
}

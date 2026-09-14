<#
.SYNOPSIS
    Upload only the facepack files that match players in your FM Stats
    Tracker save. PowerShell equivalent of upload_facepack.py -- no
    Python or extra packages required, everything ships with Windows.

.DESCRIPTION
    Asks the app which UIDs still need a photo, scans a local facepack
    folder recursively for just those <UID>.png files, resizes each to
    128 px JPEG (System.Drawing), and posts them in batches to
    /api/admin/import-photos-by-fm-id.

    Missing UIDs are printed at the end so you can add them by hand
    via the Edit Player sheet's Photo panel.

.PARAMETER FacepackDir
    Path to your facepack root folder. The script recurses into every
    subfolder, so pointing at "faces" is enough.

.PARAMETER ApiUrl
    Tracker API base URL, e.g. https://your-app.onrender.com

.PARAMETER Password
    APP_PASSWORD if you have one set on the server. Omit otherwise.

.PARAMETER DryRun
    Only report matches; do not upload.

.EXAMPLE
    .\upload_facepack.ps1 -FacepackDir "C:\FM\facepack\faces" -ApiUrl "https://foo.onrender.com" -DryRun

.EXAMPLE
    .\upload_facepack.ps1 -FacepackDir "C:\FM\facepack\faces" -ApiUrl "https://foo.onrender.com" -Password "secret"
#>

param(
    [Parameter(Mandatory=$true)][string]$FacepackDir,
    [Parameter(Mandatory=$true)][string]$ApiUrl,
    [string]$Password,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$ApiUrl = $ApiUrl.TrimEnd('/')

if (-not (Test-Path -LiteralPath $FacepackDir -PathType Container)) {
    Write-Error "Facepack directory not found: $FacepackDir"
    exit 1
}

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

Write-Host "Scanning $FacepackDir for matching files..."
$found = @{}
$scanned = 0
# Include is only honored with -Path *; walk explicitly instead so we
# handle any depth of subfolder reliably.
Get-ChildItem -LiteralPath $FacepackDir -Recurse -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Extension -match '^\.(png|jpe?g|webp|gif)$' } |
    ForEach-Object {
        $scanned++
        $stem = [System.IO.Path]::GetFileNameWithoutExtension($_.Name)
        # Accept both plain "<UID>" and the "face_<UID>" / "player_<UID>"
        # naming schemes some facepacks use.
        $digits = $null
        if ($stem -match '^\d+$') {
            $digits = $stem
        } elseif ($stem -match '^(?:face|player)_(\d+)$') {
            $digits = $Matches[1]
        }
        if ($digits) {
            $fmId = [int64]$digits
            if ($wanted.ContainsKey($fmId) -and -not $found.ContainsKey($fmId)) {
                $found[$fmId] = $_
            }
        }
    }
Write-Host ("  scanned {0} files; matched {1}/{2}" -f $scanned, $found.Count, $wanted.Count)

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
        $scale = if ($maxDim -gt 128) { 128.0 / $maxDim } else { 1.0 }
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

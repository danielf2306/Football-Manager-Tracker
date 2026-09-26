<#
.SYNOPSIS
    Upload competition trophy photos (and optionally competition logos)
    from a Football Manager graphics pack — e.g. the sortitoutsi
    Trophies Megapack — into your FM Stats Tracker.

.DESCRIPTION
    Reads the "Competitions" manager rollup from your app, keeps only
    the competitions that already have an FM ID entered on that page,
    then recursively scans the pack folder(s) for a matching
    <fm_id>.png (or .jpg / .webp). Each match is resized to 128 px,
    JPEG-encoded, and PUT to /api/competitions/:comp/trophy or /logo.

    Nothing is uploaded for competitions that don't yet have an FM ID —
    open Settings → Data tools → "Competition logos & trophies" and
    fill the FM ID field for each row first.

.PARAMETER TrophyDir
    Path to the trophies megapack root. The script recurses into every
    subfolder. Example:
      "C:\Users\USER\OneDrive\Documents\Sports Interactive\Football Manager 26\graphics\sortitoutsi Trophies Megapack 2025.11"

.PARAMETER LogoDir
    Optional path to a competition-logo pack. Same file layout
    (<fm_id>.png). Omit to skip logo uploads.

.PARAMETER ApiUrl
    Tracker API base URL, e.g. https://football-manager-tracker.onrender.com

.PARAMETER Password
    APP_PASSWORD if you have one set on the server. Omit otherwise.

.PARAMETER DryRun
    Print what would upload and stop. No files sent.

.PARAMETER Overwrite
    By default, competitions that already have an image on file are
    skipped. Pass -Overwrite to replace them.

.EXAMPLE
    .\upload_competition_pack.ps1 `
      -TrophyDir "C:\Users\USER\OneDrive\Documents\Sports Interactive\Football Manager 26\graphics\sortitoutsi Trophies Megapack 2025.11" `
      -ApiUrl "https://football-manager-tracker.onrender.com" `
      -Password "your-app-password" `
      -DryRun

.EXAMPLE
    .\upload_competition_pack.ps1 `
      -TrophyDir "C:\...\sortitoutsi Trophies Megapack 2025.11" `
      -LogoDir "C:\...\Competition Logos Pack" `
      -ApiUrl "https://football-manager-tracker.onrender.com" `
      -Password "your-app-password"
#>

param(
    [Parameter(Mandatory=$true)][string]$TrophyDir,
    [string]$LogoDir,
    [Parameter(Mandatory=$true)][string]$ApiUrl,
    [string]$Password,
    [switch]$DryRun,
    [switch]$Overwrite
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$ApiUrl = $ApiUrl.TrimEnd('/')

if (-not (Test-Path -LiteralPath $TrophyDir -PathType Container)) {
    Write-Error "Trophy directory not found: $TrophyDir"
    exit 1
}
if ($LogoDir -and -not (Test-Path -LiteralPath $LogoDir -PathType Container)) {
    Write-Error "Logo directory not found: $LogoDir"
    exit 1
}

$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession

if ($Password) {
    Write-Host "Logging in..."
    $loginBody = @{ password = $Password } | ConvertTo-Json -Compress
    Invoke-RestMethod -Uri "$ApiUrl/api/auth/login" -Method Post -Body $loginBody `
        -ContentType 'application/json' -WebSession $session | Out-Null
}

Write-Host "Fetching competitions manifest..."
$response = Invoke-RestMethod -Uri "$ApiUrl/api/competitions/manager" -WebSession $session
$rows = @($response.competitions)
if ($rows.Count -eq 0) {
    Write-Host "No competitions on record yet. Upload a match first."
    exit 0
}

# Keep only rows the user has already tagged with an FM ID. The
# manager sheet is where they enter these — no ID, no upload.
$withId = @($rows | Where-Object { $_.fm_id -and $_.fm_id.ToString().Trim() -ne '' })
if ($withId.Count -eq 0) {
    Write-Host "No competitions have an FM ID set. Open Settings > Data tools > 'Competition logos & trophies' and fill in the FM ID field for each row you want to auto-upload."
    exit 0
}
Write-Host ("  {0} of {1} competitions have an FM ID." -f $withId.Count, $rows.Count)

# Scan a pack directory for <fm_id>.<ext> matches. Returns a hashtable
# fm_id -> FileInfo.
function Get-PackMatches {
    param([string]$Dir, [hashtable]$Wanted)
    $found = @{}
    $scanned = 0
    Get-ChildItem -LiteralPath $Dir -Recurse -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Extension -match '^\.(png|jpe?g|webp|gif)$' } |
        ForEach-Object {
            $scanned++
            $stem = [System.IO.Path]::GetFileNameWithoutExtension($_.Name)
            if ($stem -match '^\d+$' -and $Wanted.ContainsKey($stem) -and -not $found.ContainsKey($stem)) {
                $found[$stem] = $_
            }
        }
    return @{ Found = $found; Scanned = $scanned }
}

# JPEG encoder shared across resize passes.
$jpegEncoder = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() |
    Where-Object { $_.MimeType -eq 'image/jpeg' }
$encoderParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
$encoderParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter(
    [System.Drawing.Imaging.Encoder]::Quality, [long]85)

function Convert-ToDataUrl {
    param([string]$Path, [int]$MaxSide = 128)
    $bitmap = $null; $resized = $null; $graphics = $null; $ms = $null
    try {
        $bitmap = [System.Drawing.Bitmap]::FromFile($Path)
        $maxDim = [Math]::Max($bitmap.Width, $bitmap.Height)
        $scale = if ($maxDim -gt $MaxSide) { $MaxSide / [double]$maxDim } else { 1.0 }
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
        return "data:image/jpeg;base64," + [Convert]::ToBase64String($ms.ToArray())
    }
    finally {
        if ($graphics) { $graphics.Dispose() }
        if ($resized)  { $resized.Dispose()  }
        if ($bitmap)   { $bitmap.Dispose()   }
        if ($ms)       { $ms.Dispose()       }
    }
}

# Upload one image per competition through the sheet's own endpoints.
function Send-Kind {
    param(
        [string]$Kind, # "trophy" | "logo"
        [string]$Dir,
        [array]$Candidates # rows with fm_id
    )
    if (-not $Dir) { return }
    Write-Host ""
    Write-Host ("Scanning {0} pack: {1}" -f $Kind, $Dir)

    $wanted = @{}
    foreach ($c in $Candidates) {
        $id = $c.fm_id.ToString().Trim()
        if ($Kind -eq 'trophy' -and $c.has_trophy -and -not $Overwrite) { continue }
        if ($Kind -eq 'logo'   -and $c.has_logo   -and -not $Overwrite) { continue }
        $wanted[$id] = $c
    }
    if ($wanted.Count -eq 0) {
        Write-Host ("  Nothing to do for {0}s (all already uploaded — pass -Overwrite to replace)." -f $Kind)
        return
    }

    $scan = Get-PackMatches -Dir $Dir -Wanted $wanted
    $found = $scan.Found
    Write-Host ("  scanned {0} files; matched {1}/{2}" -f $scan.Scanned, $found.Count, $wanted.Count)

    $uploaded = 0
    $failed = 0
    foreach ($id in $found.Keys) {
        $comp = $wanted[$id]
        $compName = $comp.competition
        $file = $found[$id]
        try {
            if ($DryRun) {
                Write-Host ("  [dry-run] {0} <- {1} ({2})" -f $compName, $file.Name, $Kind)
                continue
            }
            $dataUrl = Convert-ToDataUrl -Path $file.FullName
            $encoded = [Uri]::EscapeDataString($compName)
            $body = if ($Kind -eq 'trophy') { @{ trophy_data_url = $dataUrl } } else { @{ logo_data_url = $dataUrl } }
            $json = $body | ConvertTo-Json -Compress
            Invoke-RestMethod -Uri "$ApiUrl/api/competitions/$encoded/$Kind" `
                -Method Put -Body $json -ContentType 'application/json' `
                -WebSession $session -TimeoutSec 60 | Out-Null
            $uploaded++
            Write-Host ("  ok  {0} <- {1}" -f $compName, $file.Name)
        } catch {
            $failed++
            Write-Host ("  fail {0} ({1}): {2}" -f $compName, $file.Name, $_.Exception.Message)
        }
    }

    $missing = @()
    foreach ($id in $wanted.Keys) {
        if (-not $found.ContainsKey($id)) { $missing += $wanted[$id] }
    }
    Write-Host ("  uploaded {0}, failed {1}, no file for {2}" -f $uploaded, $failed, $missing.Count)
    if ($missing.Count -gt 0 -and $missing.Count -le 20) {
        foreach ($m in $missing) {
            Write-Host ("    - {0} (fm_id={1})" -f $m.competition, $m.fm_id)
        }
    }
}

Send-Kind -Kind 'trophy' -Dir $TrophyDir -Candidates $withId
Send-Kind -Kind 'logo'   -Dir $LogoDir   -Candidates $withId

Write-Host ""
Write-Host "Done."

param(
  [string]$SourceIcon = (Join-Path $PSScriptRoot "..\build\icon.ico"),
  [string]$OutDir = (Join-Path $PSScriptRoot "..\build\appx")
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

if (-not (Test-Path $SourceIcon)) {
  throw "Source icon not found: $SourceIcon"
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

function Load-BestIconBitmap {
  param([string]$IcoPath)

  $bytes = [System.IO.File]::ReadAllBytes($IcoPath)
  $count = [BitConverter]::ToUInt16($bytes, 4)

  $bestWidth = 0
  $bestOffset = 0
  $bestSize = 0

  for ($i = 0; $i -lt $count; $i++) {
    $entryOffset = 6 + ($i * 16)
    $w = $bytes[$entryOffset]
    if ($w -eq 0) { $w = 256 }
    $size = [BitConverter]::ToInt32($bytes, $entryOffset + 8)
    $offset = [BitConverter]::ToInt32($bytes, $entryOffset + 12)
    if ($w -ge $bestWidth) {
      $bestWidth = $w
      $bestOffset = $offset
      $bestSize = $size
    }
  }

  # Check if the largest entry is PNG-compressed (89 50 4E 47)
  if ($bestSize -gt 8 -and
      $bytes[$bestOffset] -eq 0x89 -and
      $bytes[$bestOffset + 1] -eq 0x50 -and
      $bytes[$bestOffset + 2] -eq 0x4E -and
      $bytes[$bestOffset + 3] -eq 0x47) {
    $ms = New-Object System.IO.MemoryStream($bytes, $bestOffset, $bestSize)
    try {
      $img = [System.Drawing.Image]::FromStream($ms)
      $bmp = New-Object System.Drawing.Bitmap($img)
      $img.Dispose()
      return $bmp
    } finally {
      $ms.Dispose()
    }
  }

  # Fallback for non-PNG ICO
  $icon = New-Object System.Drawing.Icon($IcoPath, 128, 128)
  try {
    return $icon.ToBitmap()
  } finally {
    $icon.Dispose()
  }
}

$srcBmp = Load-BestIconBitmap -IcoPath $SourceIcon

function Save-TilePng {
  param(
    [string]$FileName,
    [int]$Width,
    [int]$Height,
    [double]$IconRatio = 0.72,
    [bool]$FillBackground = $false
  )

  $bmp = New-Object System.Drawing.Bitmap($Width, $Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

  if ($FillBackground) {
    $g.Clear([System.Drawing.Color]::FromArgb(255, 28, 28, 30))
  } else {
    $g.Clear([System.Drawing.Color]::Transparent)
  }

  $minSide = [Math]::Min($Width, $Height)
  $drawSize = [int][Math]::Round($minSide * $IconRatio)
  $x = [int][Math]::Round(($Width - $drawSize) / 2)
  $y = [int][Math]::Round(($Height - $drawSize) / 2)

  $g.DrawImage($srcBmp, $x, $y, $drawSize, $drawSize)
  $outPath = Join-Path $OutDir $FileName
  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)

  $g.Dispose()
  $bmp.Dispose()
  Write-Host "Generated $outPath (${Width}x${Height})"
}

Save-TilePng -FileName "StoreLogo.png"         -Width 50  -Height 50  -IconRatio 0.88 -FillBackground $false
Save-TilePng -FileName "Square44x44Logo.png"   -Width 44  -Height 44  -IconRatio 0.88 -FillBackground $false
Save-TilePng -FileName "Square150x150Logo.png" -Width 150 -Height 150 -IconRatio 0.68 -FillBackground $false
Save-TilePng -FileName "Wide310x150Logo.png"   -Width 310 -Height 150 -IconRatio 0.68 -FillBackground $false
Save-TilePng -FileName "Square310x310Logo.png" -Width 310 -Height 310 -IconRatio 0.56 -FillBackground $false
Save-TilePng -FileName "SplashScreen.png"      -Width 620 -Height 300 -IconRatio 0.45 -FillBackground $true

$srcBmp.Dispose()
Write-Host "MSIX visual assets generated in $OutDir"

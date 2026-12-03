# Ticket Forwarder logo generator.
#   Contact sheet of all options:  .\make-logo.ps1 -Sheet design\logo-options.png
#   App logos for one design:      .\make-logo.ps1 -Design 2 -OutDir assets
# Every design is measured and centered automatically, so artwork is never off-center.
param(
  [int]$Design = 0,
  [string]$OutDir,
  [string]$Sheet
)
Add-Type -AssemblyName System.Drawing

$Purple = [System.Drawing.Color]::FromArgb(255, 106, 39, 184)
$White  = [System.Drawing.Color]::White
$Fill   = 0.60   # share of the tile the artwork's longest side fills

function New-Path { New-Object System.Drawing.Drawing2D.GraphicsPath }
function P([float]$x, [float]$y) { New-Object System.Drawing.PointF $x, $y }

function Stroke($path, [float]$width, $color) { @{ Kind = 'stroke'; Path = $path; Width = $width; Color = $color } }
function FillItem($path, $color, [bool]$measure = $true) { @{ Kind = 'fill'; Path = $path; Color = $color; Measure = $measure } }

function Envelope([float]$x, [float]$y, [float]$w, [float]$h) {
  $body = New-Path; $body.AddRectangle((New-Object System.Drawing.RectangleF $x, $y, $w, $h))
  $flap = New-Path; $flap.AddLines([System.Drawing.PointF[]]@((P $x $y), (P ($x + $w/2) ($y + $h*0.56)), (P ($x + $w) $y)))
  @((Stroke $body 6 $White), (Stroke $flap 6 $White))
}

function Arrow([float]$x, [float]$cy, [float]$shaftLen, [float]$shaftH, [float]$headLen, [float]$headH) {
  $p = New-Path
  $p.AddPolygon([System.Drawing.PointF[]]@(
    (P $x ($cy - $shaftH/2)), (P ($x + $shaftLen) ($cy - $shaftH/2)), (P ($x + $shaftLen) ($cy - $headH/2)),
    (P ($x + $shaftLen + $headLen) $cy),
    (P ($x + $shaftLen) ($cy + $headH/2)), (P ($x + $shaftLen) ($cy + $shaftH/2)), (P $x ($cy + $shaftH/2))))
  $p
}

function Get-Design([int]$n) {
  $script:CurrentDesign = $n
  switch ($n) {
    1 { # Envelope with an arrow breaking out of the corner. Centered on the envelope only.
      # The envelope outline stops short of the bottom right corner (rounded ends),
      # leaving a clean gap where the arrow breaks out.
      $body = New-Path
      $body.AddLines([System.Drawing.PointF[]]@((P 29 36), (P 0 36), (P 0 0), (P 48 0), (P 48 17)))
      $flap = New-Path
      $flap.AddLines([System.Drawing.PointF[]]@((P 0 0), (P 24 20), (P 48 0)))
      $arrow = Arrow 36 36 12 11 13 26
      return @(
        (Stroke $body 6 $White),
        (Stroke $flap 6 $White),
        (FillItem $arrow $White $false))       # not measured: the envelope sets the center
    }
    2 { # Envelope with a round forward badge
      $ring = New-Path; $ring.AddEllipse(31, 19, 30, 30)
      $disc = New-Path; $disc.AddEllipse(31, 19, 30, 30)
      $a = Arrow 37 34 9 6 9 16
      return @((Envelope 0 0 48 36)) + @(
        (Stroke $ring 7 $Purple),
        (FillItem $disc $White),
        (FillItem $a $Purple $false))
    }
    3 { # Bold forward arrow, like a mail client's Forward button
      $curve = New-Path
      $curve.AddLine((P 0 46), (P 0 38))
      $curve.AddBezier((P 0 38), (P 0 22), (P 10 16), (P 26 16))
      $curve.AddLine((P 26 16), (P 46 16))
      $head = New-Path
      $head.AddPolygon([System.Drawing.PointF[]]@((P 44 0), (P 66 16), (P 44 32)))
      return @((Stroke $curve 11 $White), (FillItem $head $White))
    }
    4 { # Envelope in motion (speed lines)
      $lines = @()
      foreach ($l in @(@(6, 8, 20), @(0, 18, 20), @(6, 28, 20))) {
        $p = New-Path; $p.AddLine((P $l[0] $l[1]), (P $l[2] $l[1])); $lines += (Stroke $p 6 $White)
      }
      return $lines + (Envelope 30 0 48 36)
    }
  }
}

function New-Pen($item) {
  $pen = New-Object System.Drawing.Pen $item.Color, $item.Width
  $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen
}

function Draw-Tile($g, $items, [float]$x, [float]$y, [float]$size, [bool]$background = $true, [float]$cornerShare = 0.2) {
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

  if ($background -and $cornerShare -le 0) {
    # Square corners: the Zendesk Marketplace rounds app icons itself. No smoothing, so edges are solid.
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::None
    $g.FillRectangle((New-Object System.Drawing.SolidBrush $Purple), $x, $y, $size, $size)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  } elseif ($background) {
    $r = $size * $cornerShare
    $bg = New-Path
    $bg.AddArc($x, $y, 2*$r, 2*$r, 180, 90)
    $bg.AddArc($x + $size - 2*$r, $y, 2*$r, 2*$r, 270, 90)
    $bg.AddArc($x + $size - 2*$r, $y + $size - 2*$r, 2*$r, 2*$r, 0, 90)
    $bg.AddArc($x, $y + $size - 2*$r, 2*$r, 2*$r, 90, 90)
    $bg.CloseFigure()
    $g.FillPath((New-Object System.Drawing.SolidBrush $Purple), $bg)
  }

  # Measure the visible white artwork (purple cut-outs don't count).
  $bounds = [System.Drawing.RectangleF]::Empty
  foreach ($it in $items) {
    if ($it.Color -ne $White) { continue }
    if ($it.Kind -eq 'fill' -and -not $it.Measure) { continue }
    $b = if ($it.Kind -eq 'stroke') { $it.Path.GetBounds((New-Object System.Drawing.Drawing2D.Matrix), (New-Pen $it)) } else { $it.Path.GetBounds() }
    $bounds = if ($bounds.IsEmpty) { $b } else { [System.Drawing.RectangleF]::Union($bounds, $b) }
  }
  $share = if ($script:CurrentDesign -eq 1) { 0.52 } else { $Fill }  # design 1: leave room for the arrow
  $scale = $size * $share / [Math]::Max($bounds.Width, $bounds.Height)

  $state = $g.Save()
  $g.TranslateTransform($x + $size/2, $y + $size/2)
  $g.ScaleTransform($scale, $scale)
  $g.TranslateTransform(-($bounds.X + $bounds.Width/2), -($bounds.Y + $bounds.Height/2))
  foreach ($it in $items) {
    if ($it.Kind -eq 'stroke') { $g.DrawPath((New-Pen $it), $it.Path) }
    else { $g.FillPath((New-Object System.Drawing.SolidBrush $it.Color), $it.Path) }
  }
  $g.Restore($state)
}

function Save-Logo([int]$n, [int]$size, [string]$path) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.Clear([System.Drawing.Color]::Transparent)
  Draw-Tile $g (Get-Design $n) 0 0 $size $true 0   # square corners, as the Marketplace requires
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}

if ($Sheet) {
  $names = @('1  Envelope + arrow', '2  Envelope + badge', '3  Forward arrow', '4  Envelope in motion')
  $tile = 220; $gap = 40; $w = 4 * $tile + 5 * $gap; $h = 380
  $bmp = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.Clear([System.Drawing.Color]::FromArgb(255, 248, 249, 249))
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias
  $font = New-Object System.Drawing.Font 'Segoe UI', 13, ([System.Drawing.FontStyle]::Bold)
  $small = New-Object System.Drawing.Font 'Segoe UI', 10
  $ink = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 47, 57, 65))
  $muted = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 104, 115, 125))
  # Faint crosshair to show centering
  $guide = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(70, 255, 255, 255)), 1
  for ($i = 1; $i -le 4; $i++) {
    $x = $gap + ($i - 1) * ($tile + $gap)
    $g.DrawString($names[$i - 1], $font, $ink, $x, 16)
    Draw-Tile $g (Get-Design $i) $x 50 $tile
    $g.DrawLine($guide, $x + $tile/2, 50, $x + $tile/2, 50 + $tile)
    $g.DrawLine($guide, $x, 50 + $tile/2, $x + $tile, 50 + $tile/2)
    Draw-Tile $g (Get-Design $i) $x 290 48
    Draw-Tile $g (Get-Design $i) ($x + 60) 302 24
    $g.DrawString('sidebar sizes', $small, $muted, $x + 92, 304)
  }
  $bmp.Save($Sheet, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
  Write-Output "Sheet written to $Sheet"
}

if ($Design -gt 0) {
  Save-Logo $Design 320 (Join-Path $OutDir 'logo.png')
  Save-Logo $Design 128 (Join-Path $OutDir 'logo-small.png')
  Write-Output "Design $Design written to $OutDir"
}

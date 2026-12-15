@echo off
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c=Get-Content -LiteralPath '%~f0' -Encoding UTF8; $i=[Array]::IndexOf($c,'#__PS__'); Invoke-Expression (($c[($i+1)..($c.Length-1)]) -join [Environment]::NewLine)"
if %errorlevel% neq 0 pause
goto :eof
#__PS__
$ErrorActionPreference = 'Stop'
$Port = 8765
$Url  = "http://localhost:$Port/"
$Here = (Get-Location).Path
$candidates = @(
  (Join-Path $Here 'index.html'),
  (Join-Path $Here 'game.html'),
  (Join-Path $Here 'dist\index.html'),
  (Join-Path (Split-Path -Parent $Here) 'dist\index.html')
)
$File = $null
foreach ($c in $candidates) { if (Test-Path -LiteralPath $c) { $File = $c; break } }
if (-not $File) {
  Write-Host ''
  Write-Host '게임 파일(index.html)을 찾지 못했어요.' -ForegroundColor Red
  Write-Host '게임실행.bat 과 같은 폴더에 index.html 을 두거나 압축을 푼 폴더에서 실행해 주세요.'
  exit 1
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($Url)
try {
  $listener.Start()
} catch {
  $ours = $false
  try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri ($Url + '__kbrg_alive'); $ours = ($r.Content -eq 'kbrg5') } catch {}
  if ($ours) {
    Write-Host '게임이 이미 켜져 있어요. 브라우저를 열게요.' -ForegroundColor Yellow
    Start-Process $Url
    exit 0
  }
  Write-Host ''
  Write-Host "다른 프로그램이 $Port 번 포트를 쓰고 있어서 게임을 켤 수 없어요." -ForegroundColor Red
  Write-Host '그 프로그램을 끄거나 컴퓨터를 다시 켠 뒤 다시 실행해 주세요.'
  exit 1
}

$bytes = [System.IO.File]::ReadAllBytes($File)
$worker = {
  param($listener, $bytes)
  while ($listener.IsListening) {
    try { $ctx = $listener.GetContext() } catch { break }
    try {
      $req = $ctx.Request; $res = $ctx.Response
      $path = $req.Url.AbsolutePath
      $res.Headers.Add('Cache-Control', 'no-store')
      $res.Headers.Add('Referrer-Policy', 'strict-origin-when-cross-origin')
      if ($path -eq '/__kbrg_alive') {
        $b = [System.Text.Encoding]::ASCII.GetBytes('kbrg5'); $res.ContentType = 'text/plain'
        $res.ContentLength64 = $b.Length; $res.OutputStream.Write($b, 0, $b.Length)
      } elseif ($path -eq '/__yt_audio') {
        $qs = $req.QueryString['id']
        if (-not $qs -or $qs -notmatch '^[A-Za-z0-9_-]{11}$') {
          $res.StatusCode = 400
          $b = [System.Text.Encoding]::UTF8.GetBytes('{"error":"invalid-id"}'); $res.ContentType = 'application/json'
          $res.ContentLength64 = $b.Length; $res.OutputStream.Write($b, 0, $b.Length)
        } else {
          $ytdlp = $null
          $cmd = Get-Command 'yt-dlp' -ErrorAction SilentlyContinue
          if ($cmd) { $ytdlp = $cmd.Source }
          if (-not $ytdlp) {
            $found = Get-ChildItem -Path "$env:LOCALAPPDATA\Programs\Python\Python*\Scripts\yt-dlp.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($found) { $ytdlp = $found.FullName }
          }
          if (-not $ytdlp) {
            $res.StatusCode = 501
            $b = [System.Text.Encoding]::UTF8.GetBytes('{"error":"no-ytdlp"}'); $res.ContentType = 'application/json'
            $res.ContentLength64 = $b.Length; $res.OutputStream.Write($b, 0, $b.Length)
          } else {
            $cacheDir = [System.IO.Path]::GetTempPath()
            $cached = Get-ChildItem -Path (Join-Path $cacheDir ("kbrg_yt_" + $qs + ".*")) -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.m4a','.webm','.mp3','.opus','.ogg' } | Select-Object -First 1
            if (-not $cached) {
              $outTpl = Join-Path $cacheDir ("kbrg_yt_" + $qs + ".%(ext)s")
              $pinfo = New-Object System.Diagnostics.ProcessStartInfo
              $pinfo.FileName = $ytdlp
              $pinfo.Arguments = "-f `"bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio`" --no-playlist --no-part -o `"$outTpl`" `"https://www.youtube.com/watch?v=$qs`""
              $pinfo.UseShellExecute = $false
              $pinfo.CreateNoWindow = $true
              $pinfo.RedirectStandardError = $true
              $pinfo.RedirectStandardOutput = $true
              $proc = [System.Diagnostics.Process]::Start($pinfo)
              [void]$proc.WaitForExit(60000)
              $cached = Get-ChildItem -Path (Join-Path $cacheDir ("kbrg_yt_" + $qs + ".*")) -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.m4a','.webm','.mp3','.opus','.ogg' } | Select-Object -First 1
            }
            if ($cached -and $cached.Length -gt 1024) {
              $ab = [System.IO.File]::ReadAllBytes($cached.FullName)
              $res.ContentType = if ($cached.Extension -eq '.webm') { 'audio/webm' } elseif ($cached.Extension -eq '.m4a') { 'audio/mp4' } else { 'application/octet-stream' }
              $res.ContentLength64 = $ab.Length
              $res.OutputStream.Write($ab, 0, $ab.Length)
            } else {
              $res.StatusCode = 502
              $b = [System.Text.Encoding]::UTF8.GetBytes('{"error":"유튜브 오디오를 내려받지 못했어요."}'); $res.ContentType = 'application/json; charset=utf-8'
              $res.ContentLength64 = $b.Length; $res.OutputStream.Write($b, 0, $b.Length)
            }
          }
        }
      } elseif ($path -eq '/__yt_analyze') {
        $qs = $req.QueryString['id']
        if (-not $qs -or $qs -notmatch '^[A-Za-z0-9_-]{11}$') {
          $res.StatusCode = 400
          $b = [System.Text.Encoding]::UTF8.GetBytes('{"error":"invalid-id"}'); $res.ContentType = 'application/json'
          $res.ContentLength64 = $b.Length; $res.OutputStream.Write($b, 0, $b.Length)
        } else {
          $pyScript = @((Join-Path $Here 'analyze_audio.py'), (Join-Path (Split-Path -Parent $Here) 'launcher\analyze_audio.py')) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
          $pyExe = (Get-Command 'python' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
          if (-not $pyScript -or -not $pyExe) {
            $res.StatusCode = 501
            $b = [System.Text.Encoding]::UTF8.GetBytes('{"error":"no-python"}'); $res.ContentType = 'application/json'
            $res.ContentLength64 = $b.Length; $res.OutputStream.Write($b, 0, $b.Length)
          } else {
            $cacheDir = [System.IO.Path]::GetTempPath()
            $jsonCache = Join-Path $cacheDir ("kbrg_yt_" + $qs + "_py.json")
            if (-not (Test-Path -LiteralPath $jsonCache)) {
              $cached = Get-ChildItem -Path (Join-Path $cacheDir ("kbrg_yt_" + $qs + ".*")) -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.m4a','.webm','.mp3','.opus','.ogg' } | Select-Object -First 1
              if (-not $cached) {
                $ytdlp = (Get-Command 'yt-dlp' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
                if (-not $ytdlp) { $ytdlp = (Get-ChildItem -Path "$env:LOCALAPPDATA\Programs\Python\Python*\Scripts\yt-dlp.exe" -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName) }
                if ($ytdlp) {
                  $outTpl = Join-Path $cacheDir ("kbrg_yt_" + $qs + ".%(ext)s")
                  $pinfo = New-Object System.Diagnostics.ProcessStartInfo
                  $pinfo.FileName = $ytdlp
                  $pinfo.Arguments = "-f `"bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio`" --no-playlist --no-part -o `"$outTpl`" `"https://www.youtube.com/watch?v=$qs`""
                  $pinfo.UseShellExecute = $false; $pinfo.CreateNoWindow = $true
                  $proc = [System.Diagnostics.Process]::Start($pinfo); [void]$proc.WaitForExit(60000)
                  $cached = Get-ChildItem -Path (Join-Path $cacheDir ("kbrg_yt_" + $qs + ".*")) -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.m4a','.webm','.mp3','.opus','.ogg' } | Select-Object -First 1
                }
              }
              if ($cached -and $cached.Length -gt 1024) {
                $p2 = New-Object System.Diagnostics.ProcessStartInfo
                $p2.FileName = $pyExe
                $p2.Arguments = "`"$pyScript`" `"$($cached.FullName)`""
                $p2.UseShellExecute = $false; $p2.CreateNoWindow = $true
                $p2.RedirectStandardOutput = $true; $p2.RedirectStandardError = $true
                $proc2 = [System.Diagnostics.Process]::Start($p2)
                $jsonOut = $proc2.StandardOutput.ReadToEnd()
                [void]$proc2.WaitForExit(60000)
                if ($proc2.ExitCode -eq 0 -and $jsonOut.Length -gt 100) {
                  [System.IO.File]::WriteAllText($jsonCache, $jsonOut, [System.Text.Encoding]::UTF8)
                }
              }
            }
            if (Test-Path -LiteralPath $jsonCache) {
              $jb = [System.IO.File]::ReadAllBytes($jsonCache)
              $res.ContentType = 'application/json; charset=utf-8'
              $res.ContentLength64 = $jb.Length
              $res.OutputStream.Write($jb, 0, $jb.Length)
            } else {
              $res.StatusCode = 502
              $b = [System.Text.Encoding]::UTF8.GetBytes('{"error":"Python 멜로디 분석에 실패했어요."}'); $res.ContentType = 'application/json; charset=utf-8'
              $res.ContentLength64 = $b.Length; $res.OutputStream.Write($b, 0, $b.Length)
            }
          }
        }
      } elseif (($path -eq '/' -or $path -eq '/index.html' -or $path -eq '/game.html') -and ($req.HttpMethod -eq 'GET' -or $req.HttpMethod -eq 'HEAD')) {
        $res.ContentType = 'text/html; charset=utf-8'
        $res.ContentLength64 = $bytes.Length
        if ($req.HttpMethod -eq 'GET') { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
      } else {
        $res.StatusCode = 404
        $b = [System.Text.Encoding]::UTF8.GetBytes('not found'); $res.ContentLength64 = $b.Length; $res.OutputStream.Write($b, 0, $b.Length)
      }
    } catch {
    } finally {
      try { $ctx.Response.Close() } catch {}
    }
  }
}
$pool = [RunspaceFactory]::CreateRunspacePool(1, 4)
$pool.Open()
$jobs = @()
for ($i = 0; $i -lt 4; $i++) {
  $ps = [PowerShell]::Create(); $ps.RunspacePool = $pool
  [void]$ps.AddScript($worker).AddArgument($listener).AddArgument($bytes)
  $jobs += [PSCustomObject]@{ PS = $ps; Handle = $ps.BeginInvoke() }
}

Write-Host ''
Write-Host '건반 리듬게임이 켜졌어요!' -ForegroundColor Green
Write-Host "브라우저 주소: $Url"
Write-Host '게임을 끝내려면 이 검은 창을 닫으세요.'
Write-Host ''
Start-Process $Url
try {
  while ($listener.IsListening) { Start-Sleep -Seconds 1 }
} finally {
  $listener.Stop(); $listener.Close()
  foreach ($j in $jobs) { try { $j.PS.Dispose() } catch {} }
  $pool.Close()
}

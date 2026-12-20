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

# 자동 최신화: 사이트에 새 버전이 있으면 이 폴더의 index.html 을 받아 바꿈. 실패하면 있던 파일로 그대로 켬.
# (곡 목록 yt-library.json 은 이 PC 에서 만든 곡이 들어 있어서 건드리지 않음. 온라인 곡 목록은 게임이 알아서 합침)
$IndexPath = Join-Path $Here 'index.html'
if ($File -eq $IndexPath) {
  $SiteUrl = 'https://heeilnam-netizen.github.io/rhythm-game/'
  $NewPath = $IndexPath + '.new'
  try {
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $readBuild = {
      param($p)
      $fs = [System.IO.File]::OpenRead($p); $buf = New-Object byte[] 8192; $n = $fs.Read($buf, 0, 8192); $fs.Close()
      if ([System.Text.Encoding]::UTF8.GetString($buf, 0, $n) -match 'name="kbrg-build" content="([^"]+)"') { $Matches[1] } else { '' }
    }
    $mine = & $readBuild $IndexPath
    $stamp = [DateTime]::UtcNow.Ticks
    $vr = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri ($SiteUrl + 'version.json?t=' + $stamp)
    $latest = if ($vr.Content -match '"build"\s*:\s*"([^"]+)"') { $Matches[1] } else { '' }
    if ($latest -and [string]::CompareOrdinal($latest, $mine) -gt 0) {
      Write-Host '새 버전이 있어요. 받는 중...' -ForegroundColor Cyan
      Invoke-WebRequest -UseBasicParsing -TimeoutSec 90 -Uri ($SiteUrl + 'index.html?t=' + $stamp) -OutFile $NewPath
      $got = & $readBuild $NewPath
      if ((Get-Item -LiteralPath $NewPath).Length -gt 500000 -and $got -eq $latest) {
        Copy-Item -LiteralPath $IndexPath -Destination (Join-Path $Here 'index.prev.html') -Force
        Move-Item -LiteralPath $NewPath -Destination $IndexPath -Force
        Write-Host '최신 버전으로 바꿨어요.' -ForegroundColor Green
      } else {
        Remove-Item -LiteralPath $NewPath -Force -ErrorAction SilentlyContinue
        Write-Host '받은 파일이 이상해서 있던 버전으로 켤게요.' -ForegroundColor Yellow
      }
    }
  } catch {
    Remove-Item -LiteralPath $NewPath -Force -ErrorAction SilentlyContinue
    Write-Host '새 버전 확인을 못 했어요(인터넷 연결 확인). 있던 버전으로 켤게요.' -ForegroundColor Yellow
  }
  $ErrorActionPreference = 'Stop'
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
  param($listener, $bytes, $Here)
  while ($listener.IsListening) {
    try { $ctx = $listener.GetContext() } catch { break }
    try {
      $req = $ctx.Request; $res = $ctx.Response
      $path = $req.Url.AbsolutePath
      $res.Headers.Add('Cache-Control', 'no-store')
      $res.Headers.Add('Referrer-Policy', 'strict-origin-when-cross-origin')
      $origin = $req.Headers['Origin']
      $okOrigin = (-not $origin) -or ($origin -ceq 'https://heeilnam-netizen.github.io') -or ($origin -match '^http://(localhost|127\.0\.0\.1):8765$')
      if ($origin -and $okOrigin) {
        $res.Headers.Add('Access-Control-Allow-Origin', $origin)
        $res.Headers.Add('Vary', 'Origin')
        $res.Headers.Add('Access-Control-Allow-Private-Network', 'true')
        $res.Headers.Add('Access-Control-Allow-Methods', 'GET, HEAD, POST, DELETE, OPTIONS')
        $res.Headers.Add('Access-Control-Allow-Headers', 'Content-Type, X-KBRG')
      }
      $needKey = ($path -eq '/__yt_audio') -or ($path -eq '/__yt_analyze') -or ($path -eq '/__yt_library' -and $req.HttpMethod -ne 'GET')
      if (-not $okOrigin) {
        $res.StatusCode = 403
      } elseif ($req.HttpMethod -eq 'OPTIONS') {
        $res.StatusCode = 204
      } elseif ($needKey -and $req.Headers['X-KBRG'] -ne '1') {
        $res.StatusCode = 403
      } elseif ($path -eq '/__kbrg_alive') {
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
          if (-not $pyExe -or $pyExe -like '*\WindowsApps\*') {
            $pyExe = (Get-ChildItem -Path "$env:LOCALAPPDATA\Programs\Python\Python*\python.exe", "C:\Python*\python.exe" -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName)
          }
          # 방법 C(mode=ai): 따로 설치한 ai 폴더의 파이썬(PyTorch·Demucs·Beat This!)으로 분석. 없으면 no-ai → 게임이 B 로 대신함
          $aiMode = ($req.QueryString['mode'] -eq 'ai')
          if ($aiMode) {
            $aiDir = @((Join-Path $Here 'ai'), (Join-Path (Split-Path -Parent $Here) 'ai')) | Where-Object { Test-Path -LiteralPath (Join-Path $_ 'venv\Scripts\python.exe') } | Select-Object -First 1
            $pyScript = @((Join-Path $Here 'analyze_ai.py'), (Join-Path (Split-Path -Parent $Here) 'launcher\analyze_ai.py')) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
            $pyExe = if ($aiDir) { Join-Path $aiDir 'venv\Scripts\python.exe' } else { $null }
            if ($aiDir) { $env:TORCH_HOME = Join-Path $aiDir 'models' }
          }
          if ($aiMode -and (-not $pyScript -or -not $pyExe)) {
            $res.StatusCode = 501
            $b = [System.Text.Encoding]::UTF8.GetBytes('{"error":"no-ai"}'); $res.ContentType = 'application/json'
            $res.ContentLength64 = $b.Length; $res.OutputStream.Write($b, 0, $b.Length)
          } elseif (-not $pyScript -or -not $pyExe) {
            $res.StatusCode = 501
            $b = [System.Text.Encoding]::UTF8.GetBytes('{"error":"no-python"}'); $res.ContentType = 'application/json'
            $res.ContentLength64 = $b.Length; $res.OutputStream.Write($b, 0, $b.Length)
          } else {
            $cacheDir = [System.IO.Path]::GetTempPath()
            $jsonCache = Join-Path $cacheDir ("kbrg_yt_" + $qs + $(if ($aiMode) { "_ai_v1.json" } else { "_py_v3.json" }))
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
                $p2.Arguments = "`"$pyScript`" `"$($cached.FullName)`" `"$jsonCache`""
                $p2.UseShellExecute = $false; $p2.CreateNoWindow = $true
                $proc2 = [System.Diagnostics.Process]::Start($p2)
                [void]$proc2.WaitForExit(300000)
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
      } elseif ($path -eq '/__yt_library') {
        $libPath = Join-Path $Here 'yt-library.json'
        if ($req.HttpMethod -eq 'GET') {
          if (Test-Path -LiteralPath $libPath) {
            $lb = [System.IO.File]::ReadAllBytes($libPath)
            $res.ContentType = 'application/json; charset=utf-8'
            $res.ContentLength64 = $lb.Length
            $res.OutputStream.Write($lb, 0, $lb.Length)
          } else {
            $lb = [System.Text.Encoding]::UTF8.GetBytes('{"songs":[]}')
            $res.ContentType = 'application/json; charset=utf-8'
            $res.ContentLength64 = $lb.Length
            $res.OutputStream.Write($lb, 0, $lb.Length)
          }
        } elseif ($req.HttpMethod -eq 'POST') {
          $sr = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
          $bodyText = $sr.ReadToEnd()
          $sr.Close()
          $entry = $null
          if ($bodyText.Length -lt 400000) { try { $entry = $bodyText | ConvertFrom-Json } catch { $entry = $null } }
          if (-not $entry -or "$($entry.videoId)" -notmatch '^[A-Za-z0-9_-]{11}$') { $res.StatusCode = 400; continue }
          $songs = @()
          if (Test-Path -LiteralPath $libPath) {
            try {
              $cur = [System.IO.File]::ReadAllText($libPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
              if ($cur -and $cur.songs) { $songs = @($cur.songs) }
            } catch { $songs = @() }
          }
          $songs = @($songs | Where-Object { $_.videoId -ne $entry.videoId })
          $songs = @($entry) + $songs
          $outObj = [pscustomobject]@{ songs = $songs }
          $outJson = $outObj | ConvertTo-Json -Depth 8 -Compress
          [System.IO.File]::WriteAllText($libPath, $outJson, (New-Object System.Text.UTF8Encoding($false)))
          $okb = [System.Text.Encoding]::UTF8.GetBytes('{"ok":true}')
          $res.ContentType = 'application/json; charset=utf-8'
          $res.ContentLength64 = $okb.Length
          $res.OutputStream.Write($okb, 0, $okb.Length)
        } elseif ($req.HttpMethod -eq 'DELETE') {
          $delId = $req.QueryString['id']
          if ((Test-Path -LiteralPath $libPath) -and $delId -and $delId -match '^[A-Za-z0-9_-]{11}$') {
            try {
              $cur = [System.IO.File]::ReadAllText($libPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
              $songs = @($cur.songs | Where-Object { $_.videoId -ne $delId })
              $outJson = ([pscustomobject]@{ songs = $songs }) | ConvertTo-Json -Depth 8 -Compress
              [System.IO.File]::WriteAllText($libPath, $outJson, (New-Object System.Text.UTF8Encoding($false)))
            } catch {}
          }
          $okb = [System.Text.Encoding]::UTF8.GetBytes('{"ok":true}')
          $res.ContentType = 'application/json; charset=utf-8'
          $res.ContentLength64 = $okb.Length
          $res.OutputStream.Write($okb, 0, $okb.Length)
        }
      } elseif ($path -eq '/yt-library.json' -and ($req.HttpMethod -eq 'GET' -or $req.HttpMethod -eq 'HEAD')) {
        $libPath = Join-Path $Here 'yt-library.json'
        $lb = if (Test-Path -LiteralPath $libPath) { [System.IO.File]::ReadAllBytes($libPath) } else { [System.Text.Encoding]::UTF8.GetBytes('{"songs":[]}') }
        $res.ContentType = 'application/json; charset=utf-8'
        $res.ContentLength64 = $lb.Length
        if ($req.HttpMethod -eq 'GET') { $res.OutputStream.Write($lb, 0, $lb.Length) }
      } elseif (($path -eq '/' -or $path -eq '/index.html' -or $path -eq '/game.html') -and ($req.HttpMethod -eq 'GET' -or $req.HttpMethod -eq 'HEAD')) {
        $res.ContentType = 'text/html; charset=utf-8'
        $res.ContentLength64 = $bytes.Length
        if ($req.HttpMethod -eq 'GET') { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
      } else {
        $res.StatusCode = 404
        $b = [System.Text.Encoding]::UTF8.GetBytes('not found'); $res.ContentLength64 = $b.Length; $res.OutputStream.Write($b, 0, $b.Length)
      }
    } catch {
      try {
        $errMsg = $_.Exception.Message
        Write-Host "[요청 오류] $errMsg" -ForegroundColor Yellow
        $res.StatusCode = 500
        $res.ContentType = 'application/json; charset=utf-8'
        $eb = [System.Text.Encoding]::UTF8.GetBytes(('{"error":"' + ($errMsg -replace '"','\"') + '"}'))
        $res.ContentLength64 = $eb.Length
        $res.OutputStream.Write($eb, 0, $eb.Length)
      } catch {}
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
  [void]$ps.AddScript($worker).AddArgument($listener).AddArgument($bytes).AddArgument($Here)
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

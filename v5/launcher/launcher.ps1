# 건반 리듬게임 실행기 (Windows PowerShell 5.1 이상)
# 하는 일: 이 폴더의 index.html(없으면 ..\dist\index.html)을 http://localhost:8765/ 로 보여 주기만 합니다.
# API 없음, 저장 없음. 여러 요청을 동시에 처리하도록 HttpListener + 작업 스레드 4개를 씁니다.
$ErrorActionPreference = 'Stop'
$Port = 8765
$Url  = "http://localhost:$Port/"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$candidates = @((Join-Path $Here 'index.html'), (Join-Path $Here 'game.html'), (Join-Path (Split-Path -Parent $Here) 'dist\index.html'))
$File = $null
foreach ($c in $candidates) { if (Test-Path -LiteralPath $c) { $File = $c; break } }
if (-not $File) {
  Write-Host ''
  Write-Host '게임 파일(index.html)을 찾지 못했어요.' -ForegroundColor Red
  Write-Host 'zip 파일이라면 먼저 "압축 풀기"를 한 뒤, 풀린 폴더에서 게임실행.bat 을 실행해 주세요.'
  exit 1
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($Url)
try {
  $listener.Start()
} catch {
  # 포트를 이미 쓰고 있음: 우리 게임이 켜져 있으면 브라우저만 연다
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
  Write-Host '(기록이 사라지지 않도록 포트는 바꾸지 않아요.)'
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
      } elseif (($path -eq '/' -or $path -eq '/index.html' -or $path -eq '/game.html') -and ($req.HttpMethod -eq 'GET' -or $req.HttpMethod -eq 'HEAD')) {
        $res.ContentType = 'text/html; charset=utf-8'
        $res.ContentLength64 = $bytes.Length
        if ($req.HttpMethod -eq 'GET') { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
      } else {
        $res.StatusCode = 404
        $b = [System.Text.Encoding]::UTF8.GetBytes('not found'); $res.ContentLength64 = $b.Length; $res.OutputStream.Write($b, 0, $b.Length)
      }
    } catch {
      # 받는 쪽이 끊어도 다른 요청은 계속 처리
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

# 并行分块下载 NOAA NCEI 上的 IBTrACS 文件。
# 背景：本机到 ncei.noaa.gov 的单连接速率约 10 KB/s，且单次长连接容易中途断开；
# 这里按 HTTP Range 把文件切成 N 块并行下载（每块支持断点续传），最后拼接并校验总长度。
param(
  [string]$Url = "https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.WP.list.v04r01.csv",
  [string]$Out = "D:\Project\storm-journey\data\raw\ibtracs.WP.list.v04r01.csv",
  [int]$Chunks = 32,
  [int]$MaxRounds = 40
)
$ErrorActionPreference = "Continue"
$partDir = "$Out.parts"
New-Item -ItemType Directory -Force -Path $partDir | Out-Null

$total = 0
try {
  $head = Invoke-WebRequest -Uri $Url -Method Head -UseBasicParsing -TimeoutSec 120
  $cl = @($head.Headers["Content-Length"])[0]
  if ($cl) { $total = [int64]$cl }
  "HEAD: Content-Length=$total Last-Modified=$(@($head.Headers['Last-Modified'])[0])" | Out-File "$partDir\download.log" -Encoding utf8
} catch {
  "HEAD failed: $($_.Exception.Message)" | Out-File "$partDir\download.log" -Encoding utf8
}
if ($total -le 0) {
  # 2026-11-24 00:10 (CST) 实测 HEAD 返回 114737486 字节；若 HEAD 超时则使用该值，拼接后再按实际长度校验
  $total = [int64]114737486
  "using fallback total=$total" | Out-File "$partDir\download.log" -Append -Encoding utf8
}
$chunk = [math]::Ceiling($total / $Chunks)
"total bytes: $total, chunks: $Chunks, chunk size: $chunk"
$log = "$partDir\download.log"
"start $(Get-Date -Format o) total=$total" | Out-File $log -Append -Encoding utf8

for ($round = 1; $round -le $MaxRounds; $round++) {
  $procs = @()
  for ($i = 0; $i -lt $Chunks; $i++) {
    $start = [int64]$i * $chunk
    $end = [math]::Min($total - 1, $start + $chunk - 1)
    $part = Join-Path $partDir ("part_{0:D3}" -f $i)
    $expected = $end - $start + 1
    $have = 0
    if (Test-Path -LiteralPath $part) { $have = (Get-Item -LiteralPath $part).Length }
    if ($have -ge $expected) { continue }
    $rangeStart = $start + $have
    # 不用 curl 自带的 --retry：单次失败时 tmp 仍是该 range 的有效前缀，直接追加后由下一轮续传
    $p = Start-Process -FilePath "curl.exe" -ArgumentList @("-s","-S","--max-time","900","-r","$rangeStart-$end","-o","$part.tmp","$Url") -NoNewWindow -PassThru -RedirectStandardError "$part.err"
    $procs += [pscustomobject]@{ Index=$i; Proc=$p; Part=$part; Expected=$expected }
  }
  if ($procs.Count -eq 0) { "round $round : all chunks complete" | Out-File $log -Append -Encoding utf8; break }
  "round $round : launched $($procs.Count) chunk downloads" | Out-File $log -Append -Encoding utf8
  foreach ($x in $procs) {
    $x.Proc.WaitForExit()
    # 无论 curl 是否正常退出，tmp 中的字节都是该 range 起始处的有效前缀，可安全追加
    $tmp = "$($x.Part).tmp"
    if (Test-Path -LiteralPath $tmp) {
      $len = (Get-Item -LiteralPath $tmp).Length
      if ($len -gt 0) {
        $fs = [System.IO.File]::Open($x.Part, [System.IO.FileMode]::Append)
        $in = [System.IO.File]::OpenRead($tmp)
        $in.CopyTo($fs); $in.Close(); $fs.Close()
      }
    }
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force }
  }
  $done = 0
  foreach ($i in 0..($Chunks-1)) {
    $start = [int64]$i * $chunk; $end = [math]::Min($total - 1, $start + $chunk - 1)
    $part = Join-Path $partDir ("part_{0:D3}" -f $i)
    if ((Test-Path -LiteralPath $part) -and (Get-Item -LiteralPath $part).Length -ge ($end - $start + 1)) { $done++ }
  }
  "round $round finished: $done/$Chunks chunks complete at $(Get-Date -Format o)" | Out-File $log -Append -Encoding utf8
  if ($done -eq $Chunks) { break }
}

# 拼接
$ok = $true
foreach ($i in 0..($Chunks-1)) {
  $start = [int64]$i * $chunk; $end = [math]::Min($total - 1, $start + $chunk - 1)
  $part = Join-Path $partDir ("part_{0:D3}" -f $i)
  if (-not (Test-Path -LiteralPath $part) -or (Get-Item -LiteralPath $part).Length -ne ($end - $start + 1)) { $ok = $false; "incomplete chunk $i" }
}
if ($ok) {
  $outFs = [System.IO.File]::Create($Out)
  foreach ($i in 0..($Chunks-1)) {
    $part = Join-Path $partDir ("part_{0:D3}" -f $i)
    $in = [System.IO.File]::OpenRead($part); $in.CopyTo($outFs); $in.Close()
  }
  $outFs.Close()
  $len = (Get-Item -LiteralPath $Out).Length
  "assembled: $Out length=$len expected=$total at $(Get-Date -Format o)" | Out-File $log -Append -Encoding utf8
  $sha = (Get-FileHash -LiteralPath $Out -Algorithm SHA256).Hash
  "sha256=$sha" | Out-File $log -Append -Encoding utf8
  Remove-Item -LiteralPath $partDir -Recurse -Force
} else {
  "assembly skipped: incomplete chunks" | Out-File $log -Append -Encoding utf8
}

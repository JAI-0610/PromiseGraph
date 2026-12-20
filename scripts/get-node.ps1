# Downloads the official Node.js runtime for Windows into a private folder (no installer, no admin rights,
# nothing changed on the system). Used by run.bat only when Node.js 22+ is not already installed.
# The ZIP is checked against the SHA-256 list published by nodejs.org before it is used.
param(
  [Parameter(Mandatory = $true)][string]$Version,
  [Parameter(Mandatory = $true)][ValidateSet('x64', 'arm64')][string]$Arch,
  [Parameter(Mandatory = $true)][string]$Dest,
  [string]$BaseUrl = ''
)
$ErrorActionPreference = 'Stop'
if (-not $BaseUrl) { $BaseUrl = 'https://nodejs.org/dist' }   # run.bat passes "" unless PG_NODE_BASE_URL is set
$ProgressPreference = 'SilentlyContinue'   # the progress bar makes downloads very slow in Windows PowerShell 5.1
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$name = "node-v$Version-win-$Arch"
$target = Join-Path $Dest $name
if (Test-Path (Join-Path $target 'node.exe')) { exit 0 }

$tmp = Join-Path ([IO.Path]::GetTempPath()) ("promisegraph-node-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  $zip = Join-Path $tmp "$name.zip"
  $sums = Join-Path $tmp 'SHASUMS256.txt'
  Write-Host "  Downloading $BaseUrl/v$Version/$name.zip ..."
  Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/v$Version/$name.zip" -OutFile $zip
  Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/v$Version/SHASUMS256.txt" -OutFile $sums

  $line = Get-Content $sums | Where-Object { $_.Trim().EndsWith("  $name.zip") } | Select-Object -First 1
  if (-not $line) { throw "SHASUMS256.txt has no entry for $name.zip" }
  $expected = ($line.Trim() -split '\s+')[0].ToLower()
  $actual = (Get-FileHash -Algorithm SHA256 -Path $zip).Hash.ToLower()
  if ($actual -ne $expected) { throw "Checksum mismatch for $name.zip (expected $expected, got $actual). The download may be damaged; please try again." }
  Write-Host '  Download verified. Unpacking ...'

  $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
  if (Test-Path $tar) {
    & $tar -xf $zip -C $tmp
    if ($LASTEXITCODE -ne 0) { throw 'Could not unpack the Node.js ZIP file.' }
  } else {
    Expand-Archive -Path $zip -DestinationPath $tmp -Force
  }
  if (-not (Test-Path (Join-Path $tmp "$name\node.exe"))) { throw 'The Node.js ZIP file did not contain node.exe.' }

  New-Item -ItemType Directory -Path $Dest -Force | Out-Null
  if (Test-Path $target) { Remove-Item -Recurse -Force $target }
  Move-Item -Path (Join-Path $tmp $name) -Destination $target
  Write-Host "  Node.js $Version is ready."
} catch {
  Write-Host ''
  Write-Host "  Could not set up Node.js: $($_.Exception.Message)"
  Write-Host '  Please check the internet connection and run run.bat again.'
  exit 1
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}

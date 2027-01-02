# Installs Blood 0.0.30 for Windows x86-64 into a folder, on a GitHub runner, and puts it on the later steps' PATH.
# They use this Blood, and it does not switch to another. The Windows trial uses this too.
#
#   install-blood.ps1 <folder>
param([Parameter(Mandatory)][string]$Folder)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
. (Join-Path $PSScriptRoot 'functions.ps1')

# From its GitHub release. The checksum is the one in the release's SHA256SUMS.txt.
$version = '0.0.30'
$sum = 'cd2afe5aeeb4a63d72cf7800b27bb349a99b069ddbae7592852778dbf9fddbec'
$name = "blood-$version-windows-x86_64.zip"
# Blood's own installer, at the commit of the release. It also keeps the file times that Blood needs to trust its
# bundled proof of `std`.
$commit = 'c28f09053cb2fdabfd3bd6ee6aa8222ad3614309'
$installerSum = '65312de2da87419dd4a60c38e50d41441c3e292e21a97235ced05e5b0eee9c50'

$files = (New-Item -ItemType Directory -Force -Path "$Folder-files").FullName
$zip = Join-Path $files $name
Get-Checked "https://github.com/anomalyco/blood/releases/download/v$version/$name" $sum $zip
$script = Join-Path $files 'install.ps1'
Get-Checked "https://raw.githubusercontent.com/anomalyco/blood/$commit/tools/install/install.ps1" $installerSum $script
$sums = Join-Path $files 'SHA256SUMS.txt'
Set-Content -LiteralPath $sums -Value "$sum  $name" -Encoding utf8NoBOM
pwsh -NoProfile -File $script -ArchivePath $zip -ChecksumsPath $sums -ExpectedSha256 $sum -InstallRoot $Folder -NoPathUpdate
if ($LASTEXITCODE -ne 0) { throw "Blood's installer ended with code $LASTEXITCODE" }
Add-Content -LiteralPath $env:GITHUB_PATH -Value (Join-Path $Folder 'bin') -Encoding utf8NoBOM
Add-Content -LiteralPath $env:GITHUB_ENV -Value 'BLOOD_TOOLCHAIN=local', 'BLOOD_TOOLCHAIN_AUTO=0' -Encoding utf8NoBOM

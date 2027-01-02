# Builds the app for Windows as it is released, in a copy of the workspace. ../app/build makes that copy and runs this;
# the Windows trial runs it too.
#
# The program for plugin files, bdownloader-plugins.exe, gets beside the app. Only that one has their engine, whose source
# ../wamr/add has put into the copy before.
#
#   build.ps1 -Workspace <copy of the workspace> -Work <folder> -Program <bdownloader.exe>
#
# It builds libcurl into <folder>, unless it is there, and changes the copy so that pkg/curl links it. <folder> also gets
# `licenses`, with those of libcurl and AWS-LC. Needs Blood, Clang, CMake and Visual Studio's C++ tools.
param(
    [Parameter(Mandatory)][string]$Workspace,
    [Parameter(Mandatory)][string]$Work,
    [Parameter(Mandatory)][string]$Program
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$PSNativeCommandUseErrorActionPreference = $false
$PSStyle.OutputRendering = 'PlainText'
. (Join-Path $PSScriptRoot 'functions.ps1')

function Invoke-Step([string]$File, [string[]]$Arguments) {
    Write-Host "> $File $($Arguments -join ' ')"
    & $File @Arguments | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "$File ended with code $LASTEXITCODE" }
}

New-Item -ItemType Directory -Force -Path $Work | Out-Null
$Work = (Resolve-Path -LiteralPath $Work).Path
if (-not (Get-CurlLibrary $Work 'awslc')) {
    Invoke-Step 'cmake' (Get-CurlOptions $Work 'awslc')
    Invoke-Step 'cmake' @('--build', (Get-CurlBuild $Work 'awslc'), '--config', 'Release', '--parallel')
}
# The library as it is: which protocols, TLS and proxies it has.
$protocols = Join-Path $Work 'protocols.exe'
Invoke-Step 'clang' (Get-CurlProgram $Work 'awslc' (Join-Path $LibcurlRecipe 'protocols.c') $protocols)
Invoke-Step $protocols @()
$licenses = New-Item -ItemType Directory -Force -Path (Join-Path $Work 'licenses')
Copy-Item -LiteralPath (Join-Path (Get-CurlSource $Work) 'COPYING') -Destination (Join-Path $licenses 'curl')
Copy-Item -Path (Join-Path (Get-Awslc $Work) 'licenses/*') -Destination $licenses

Use-OurCurl $Workspace $Work
# Not Blood's default of x86-64-v3, which asks for AVX2, as on Linux.
$env:BLOOD_CPU = 'x86-64-v2'
$env:LINK = New-StaticRuntime (Join-Path $Work 'crt')
# Blood unpacks .zip files with the first `tar` on the PATH. Only Windows' own can do that, and ../app/build runs in Git Bash,
# which puts its own first.
$env:PATH = (Join-Path $env:SystemRoot 'System32') + ';' + $env:PATH
Push-Location -LiteralPath $Workspace
try {
    Invoke-Step 'blood' @('pkg', 'lock')
    Invoke-Step 'blood' @('pkg', 'fetch')
    Invoke-Step 'blood' @('build', '--release', 'bd.app.main', '-o', $Program)
    # After the app, which must not have it.
    Invoke-Step 'node' @((Join-Path $PSScriptRoot '../wamr/windows.mjs'), (Join-Path $Workspace 'pkg/wasm'))
    Invoke-Step 'blood' @('build', '--release', 'bd.pluginfile.main', '-o', (Join-Path (Split-Path -Parent $Program) 'bdownloader-plugins.exe'))
} finally { Pop-Location }

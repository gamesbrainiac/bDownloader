# What the release build (build.ps1, install-blood.ps1) and the Windows trial (docs/findings/windows/trial.ps1) share.
# Dot-source it. `$Work` is a folder that keeps what was downloaded and built.

# The archive that Blood's tls.awslc pins.
$AwslcName = 'awslc-5.19.0-1-windows-x64'
$AwslcSum = '8abe41202f62287f19b816838cccf3aa258d0e39f399bf1a2a77abac702524b3'
$LibcurlRecipe = Join-Path (Split-Path -Parent $PSScriptRoot) 'libcurl'

function Get-Checked([string]$Url, [string]$Sum, [string]$To) {
    Invoke-WebRequest -Uri $Url -OutFile $To -MaximumRetryCount 3 -RetryIntervalSec 5
    $found = (Get-FileHash -LiteralPath $To -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($found -ne $Sum) { Remove-Item -LiteralPath $To; throw "wrong checksum for ${Url}: $found" }
}

function Get-Awslc([string]$Work) {
    $folder = Join-Path $Work $AwslcName
    if (-not (Test-Path -LiteralPath $folder)) {
        $zip = Join-Path $Work 'awslc.zip'
        Get-Checked "https://github.com/anomalyco/awslc/releases/download/v5.19.0-1/$AwslcName.zip" $AwslcSum $zip
        Expand-Archive -LiteralPath $zip -DestinationPath $Work
    }
    $folder
}

# The source of the curl that ../libcurl/pin.sh names, unpacked. Only its checksum is compared: the builds for Linux and
# macOS, from the same archive, also check curl's signature.
function Get-CurlSource([string]$Work) {
    $pin = @{}
    foreach ($line in Get-Content -LiteralPath (Join-Path $LibcurlRecipe 'pin.sh')) { if ($line -match '^(CURL_\w+)=(\S+)$') { $pin[$Matches[1]] = $Matches[2] } }
    $version = $pin['CURL_VERSION']
    $source = Join-Path $Work "curl-$version"
    if (-not (Test-Path -LiteralPath $source)) {
        $archive = Join-Path $Work 'curl.tar.xz'
        Get-Checked "https://github.com/curl/curl/releases/download/curl-$($version -replace '\.', '_')/curl-$version.tar.xz" $pin['CURL_SHA256'] $archive
        # Windows' own tar: the one from Git takes C: for the name of a host.
        & (Join-Path $env:SystemRoot 'System32/tar.exe') -xf $archive -C $Work | Out-Host
        if ($LASTEXITCODE -ne 0) { throw "the archive of curl $version does not unpack" }
    }
    $source
}

# Where libcurl is built with this TLS library, `awslc` or `schannel`.
function Get-CurlBuild([string]$Work, [string]$Tls) { Join-Path $Work "curl-$Tls" }

# What cmake is told to configure that build. Afterwards: cmake --build <Get-CurlBuild> --config Release --parallel
function Get-CurlOptions([string]$Work, [string]$Tls) {
    $options = @('-C', (Join-Path $LibcurlRecipe 'options.cmake'), '-S', (Get-CurlSource $Work), '-B', (Get-CurlBuild $Work $Tls), '-A', 'x64')
    if ($Tls -eq 'schannel') { return $options + @('-DCURL_USE_SCHANNEL=ON', '-DCURL_USE_OPENSSL=OFF') }
    # CMake looks for OpenSSL by these names.
    $openssl = Join-Path $Work 'openssl'
    New-Item -ItemType Directory -Force -Path (Join-Path $openssl 'lib') | Out-Null
    $awslc = Get-Awslc $Work
    Copy-Item -LiteralPath (Join-Path $awslc 'include') -Destination $openssl -Recurse -Force
    Copy-Item -LiteralPath (Join-Path $awslc 'lib/anomaly_awslc_crypto.lib') -Destination (Join-Path $openssl 'lib/libcrypto.lib')
    Copy-Item -LiteralPath (Join-Path $awslc 'lib/anomaly_awslc_ssl.lib') -Destination (Join-Path $openssl 'lib/libssl.lib')
    $options + @('-DCURL_USE_OPENSSL=ON', "-DOPENSSL_ROOT_DIR=$($openssl -replace '\\', '/')")
}

# The library of that build, or nothing if there is none.
function Get-CurlLibrary([string]$Work, [string]$Tls) {
    Get-ChildItem -Path (Get-CurlBuild $Work $Tls) -Recurse -Filter 'libcurl*.lib' -ErrorAction SilentlyContinue | Select-Object -First 1
}

$CurlSystem = 'ws2_32', 'crypt32', 'advapi32', 'bcrypt', 'iphlpapi', 'secur32', 'user32'

# What clang is told to make a small C program with that library.
function Get-CurlProgram([string]$Work, [string]$Tls, [string]$Source, [string]$Program) {
    $libs = @((Get-CurlLibrary $Work $Tls).FullName)
    if ($Tls -eq 'awslc') { $libs += @((Join-Path $Work 'openssl/lib/libssl.lib'), (Join-Path $Work 'openssl/lib/libcrypto.lib')) }
    @('-O2', '-fuse-ld=lld', '-fms-runtime-lib=dll', '-DCURL_STATICLIB', '-I', (Join-Path (Get-CurlSource $Work) 'include'), $Source) + $libs +
        @($CurlSystem | ForEach-Object { "-l$_" }) + @('-o', $Program)
}

# Makes the copy of pkg/curl in the workspace $Folder link the libcurl with AWS-LC, as ../libcurl/link does on the other systems.
function Use-OurCurl([string]$Folder, [string]$Work) {
    $vendor = New-Item -ItemType Directory -Force -Path (Join-Path $Folder 'pkg/curl/vendor/lib')
    Copy-Item -LiteralPath (Join-Path (Get-CurlSource $Work) 'include') -Destination (Join-Path $Folder 'pkg/curl/vendor') -Recurse
    Copy-Item -LiteralPath (Get-CurlLibrary $Work 'awslc').FullName -Destination (Join-Path $vendor 'curl.lib')
    Copy-Item -Path (Join-Path $Work 'openssl/lib/*.lib') -Destination $vendor
    $file = Join-Path $Folder 'pkg/curl/package.blood'
    $text = Get-Content -Raw -LiteralPath $file
    $libs = (@('curl', 'libssl', 'libcrypto') + $CurlSystem | ForEach-Object { "`"$_`"" }) -join ', '
    $new = $text.Replace('libs: ["curl"]', "include_dirs: [`"vendor/include`"], lib_dirs: [`"vendor/lib`"], libs: [$libs]").Replace('"-O2"]', '"-O2", "-DCURL_STATICLIB"]')
    if ($new -eq $text) { throw 'pkg/curl links in another way now' }
    Set-Content -LiteralPath $file -Value $new -Encoding utf8NoBOM
}

# Makes a program need no DLL of Visual C++, with Microsoft's "hybrid" runtime: the universal C runtime is a part of
# Windows, and the small rest goes into the program. Blood names msvcrt.lib and vcruntime.lib itself, and refuses flags
# for the linker in a package. So a folder that the linker looks into first has the static libraries under these names.
# Gives what the variable LINK has to say for it, which the linker reads before its own arguments.
function New-StaticRuntime([string]$Folder) {
    $lib = Get-ChildItem -Path "$env:ProgramFiles\Microsoft Visual Studio\*\*\VC\Tools\MSVC\*\lib\x64\libvcruntime.lib" -ErrorAction SilentlyContinue | Select-Object -Last 1
    if (-not $lib) { throw 'libvcruntime.lib was not found' }
    $to = (New-Item -ItemType Directory -Force -Path $Folder).FullName
    Copy-Item -LiteralPath $lib.FullName -Destination (Join-Path $to 'vcruntime.lib')
    Copy-Item -LiteralPath (Join-Path $lib.DirectoryName 'libcmt.lib') -Destination (Join-Path $to 'msvcrt.lib')
    # C code asks the DLL for these by another name, which alone does not take them out of the static library.
    $take = 'memchr', 'strchr', 'strrchr', 'strstr', 'wcschr', 'wcsrchr', 'wcsstr' | ForEach-Object { "/INCLUDE:$_" }
    "/LIBPATH:`"$to`" /NODEFAULTLIB:libucrt /NODEFAULTLIB:libvcruntime $($take -join ' ')"
}

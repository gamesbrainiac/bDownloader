# How the app is built for Windows so that it needs no DLL of Visual C++. Dot-source this, and then:
#
#   $env:LINK = New-StaticRuntime <empty folder>
#   blood build --release bd.app.main -o bdownloader.exe

# Microsoft's "hybrid" runtime: the universal C runtime is a part of Windows, and the small rest goes into the program.
# Blood names msvcrt.lib and vcruntime.lib itself, and refuses flags for the linker in a package. So a folder that the
# linker looks into first has the static libraries under these names. Gives what LINK has to say for it, which the
# linker reads before its own arguments.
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

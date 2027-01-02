#Requires -Version 7
<#
.SYNOPSIS
  The Windows trial (P7R-112). windows-trial.yml runs it on a GitHub runner, one part for each step.
.DESCRIPTION
  A question that fails does not stop the next one. Each part adds its answers to results.jsonl in
  -Out, and `-Part report` turns them into report.md. Answers: yes, no, note (a fact), or unknown
  (the test itself did not work, so it says nothing about Windows).
#>
param(
    [Parameter(Mandatory)][ValidateSet('install', 'parts', 'packages', 'programs', 'window', 'curl', 'app', 'msi', 'container', 'plugins', 'report')][string]$Part,
    [Parameter(Mandatory)][string]$Out,
    [Parameter(Mandatory)][string]$Work
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$PSNativeCommandUseErrorActionPreference = $false

$BloodVersion = '0.0.30'

$Root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
# The checked downloads, libcurl, and the C runtime, as the release has them.
. (Join-Path $Root 'packaging/windows/functions.ps1')
# What each program or part needs of this repository. tools/windows-trial.mjs checks the same workspaces on Linux.
$Workspaces = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'workspaces.json') | ConvertFrom-Json -AsHashtable
New-Item -ItemType Directory -Force -Path $Out, $Work | Out-Null
$Out = (Resolve-Path $Out).Path
$Work = (Resolve-Path $Work).Path
$Logs = Join-Path $Out 'logs'
New-Item -ItemType Directory -Force -Path $Logs | Out-Null
$Results = Join-Path $Out 'results.jsonl'

# The installed Blood is the one tested: it must not switch or download another.
$env:BLOOD_TOOLCHAIN = 'local'
$env:BLOOD_TOOLCHAIN_AUTO = '0'
$env:POWERSHELL_TELEMETRY_OPTOUT = '1'
$env:BLOOD_PKG_CACHE = Join-Path $Work 'pkgs'

function Add-Result([string]$Answer, [string]$Question, [string]$Detail = '', [string]$Log = '') {
    $row = [ordered]@{ part = $Part; answer = $Answer; question = $Question; detail = $Detail.Trim(); log = $Log }
    Add-Content -LiteralPath $Results -Value ($row | ConvertTo-Json -Compress) -Encoding utf8NoBOM
    Write-Host ("{0,-8} {1}: {2}" -f $Answer, $Question, $Detail.Trim())
}

# Runs a test. An error in it is an answer too, and the next test still runs.
function Ask([string]$Question, [scriptblock]$Test) {
    try { & $Test } catch { Add-Result 'unknown' $Question "the test stopped: $($_.Exception.Message)" }
}

function Get-FileName([string]$Text) { ($Text -replace '[^A-Za-z0-9.]+', '-').Trim('-') }

function Start-Tool([string]$File, [string[]]$Arguments = @(), [string]$Folder = $Work) {
    $info = [System.Diagnostics.ProcessStartInfo]::new($File)
    foreach ($a in $Arguments) { $info.ArgumentList.Add($a) }
    $info.WorkingDirectory = $Folder
    $info.UseShellExecute = $false
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.RedirectStandardInput = $true
    $info.StandardOutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $info.StandardErrorEncoding = [System.Text.UTF8Encoding]::new($false)
    $process = [System.Diagnostics.Process]::Start($info)
    $process.StandardInput.Close()
    [pscustomobject]@{
        Process = $process
        Line    = "$File $($Arguments -join ' ')"
        Output  = $process.StandardOutput.ReadToEndAsync()
        Errors  = $process.StandardError.ReadToEndAsync()
        Clock   = [System.Diagnostics.Stopwatch]::StartNew()
    }
}

# Waits for a tool, kills it when it is late, and writes its output to a log.
function Wait-Tool($Tool, [int]$Seconds, [string]$Log) {
    $late = -not $Tool.Process.WaitForExit($Seconds * 1000)
    if ($late) {
        try { $Tool.Process.Kill($true) } catch { Write-Host "could not stop $($Tool.Line): $($_.Exception.Message)" }
        [void]$Tool.Process.WaitForExit(10000)
    }
    # A process left behind can keep the pipe open, so this wait has a limit as well.
    $text = ''
    foreach ($stream in $Tool.Output, $Tool.Errors) {
        $text += if ($stream.Wait(10000)) { $stream.Result } else { "`n(the output did not end)`n" }
    }
    $code = if ($late) { -1 } else { $Tool.Process.ExitCode }
    $name = (Get-FileName "$Part-$Log") + '.txt'
    $head = "> $($Tool.Line)`n> code $code, $([int]$Tool.Clock.Elapsed.TotalSeconds) s$(if ($late) { ', stopped because it was late' })`n"
    Add-Content -LiteralPath (Join-Path $Logs $name) -Value ($head + $text) -Encoding utf8NoBOM
    [pscustomobject]@{ Code = $code; Late = $late; Text = $text; Log = $name; Seconds = [int]$Tool.Clock.Elapsed.TotalSeconds }
}

function Invoke-Tool([string]$File, [string[]]$Arguments, [int]$Seconds, [string]$Log, [string]$Folder = $Work) {
    Wait-Tool (Start-Tool $File $Arguments $Folder) $Seconds $Log
}

# The line that says most: the last summary of Blood's tests, or the first error.
function Get-Gist($Run) {
    $lines = @($Run.Text -split "`r?`n" | Where-Object { $_.Trim() })
    $gist = @($lines | Where-Object { $_ -match 'listed=\d+ picked=' }) | Select-Object -Last 1
    if (-not $gist) { $gist = @($lines | Where-Object { $_ -match '(?i)\berror\b|rejected|undefined symbol' }) | Select-Object -First 1 }
    if (-not $gist) { $gist = $lines | Select-Object -Last 1 }
    $late = if ($Run.Late) { 'it was stopped because it took too long; ' } else { '' }
    "$late$gist ($($Run.Seconds) s)"
}

function Add-Run([string]$Question, $Run) {
    Add-Result $(if ($Run.Code -eq 0) { 'yes' } else { 'no' }) $Question (Get-Gist $Run) $Run.Log
}

# The trial programs print lines such as `RESULT yes <question>: <detail>`.
function Add-Reported([string]$Program, $Run) {
    $n = 0
    foreach ($line in $Run.Text -split "`r?`n") {
        if ($line -match '^RESULT (yes|no|note|unknown) (.+?): (.*)$') {
            Add-Result $Matches[1] $Matches[2] $Matches[3] $Run.Log
            $n++
        }
    }
    if ($n -eq 0 -or $Run.Late -or $Run.Code -ne 0) {
        Add-Result 'unknown' "$Program, as a whole" "it gave $n answers and ended with code $($Run.Code)" $Run.Log
    }
}

function Add-Measure([string]$Name, [string]$File) {
    $mb = '{0:n2} MB' -f ((Get-Item -LiteralPath $File).Length / 1MB)
    $dumpbin = Get-ChildItem -Path "$env:ProgramFiles\Microsoft Visual Studio\*\*\VC\Tools\MSVC\*\bin\Hostx64\x64\dumpbin.exe" -ErrorAction SilentlyContinue | Select-Object -Last 1
    if (-not $dumpbin) { Add-Result 'note' "size of $Name" "$mb; dumpbin was not found, so its DLLs are not known"; return }
    $run = Invoke-Tool $dumpbin.FullName @('/nologo', '/dependents', $File) 60 "dlls of $Name"
    $dlls = @([regex]::Matches($run.Text, '(?m)^\s+(\S+\.dll)\s*$') | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique)
    # Windows has the api-ms-win-* libraries and those in the list. The rest would have to come with the app.
    $own = 'KERNEL32|USER32|GDI32|ADVAPI32|SHELL32|OLE32|OLEAUT32|WS2_32|BCRYPT|CRYPT32|SECUR32|IPHLPAPI|DWMAPI|IMM32|D3D12|DXGI|DWRITE|DCOMP|NTDLL|UIAUTOMATIONCORE|UCRTBASE'
    $extra = @($dlls | Where-Object { $_ -notmatch '^(api|ext)-ms-' -and $_ -notmatch "^($own)\.dll$" })
    $script:extraDlls = $extra
    Add-Result 'note' "size of $Name" $mb
    Add-Result 'note' "DLLs of $Name that Windows may not have" $(if ($extra) { $extra -join ', ' } else { 'none' }) $run.Log
}

# A second workspace with copies of some folders of the repository, without the members that it cannot have.
function New-Workspace([string]$Name) {
    $folder = Join-Path $Work $Name
    if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder -Recurse -Force }
    foreach ($path in $Workspaces[$Name].folders) {
        $to = Join-Path $folder $path
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $to) | Out-Null
        Copy-Item -LiteralPath (Join-Path $Root $path) -Destination $to -Recurse
    }
    $drop = @($Workspaces[$Name].without | ForEach-Object { "`"$_`"" })
    $lines = Get-Content -LiteralPath (Join-Path $Root 'workspace.blood') | Where-Object { $_.Trim() -notin $drop }
    Set-Content -LiteralPath (Join-Path $folder 'workspace.blood') -Value $lines -Encoding utf8NoBOM
    Copy-Item -LiteralPath (Join-Path $Root 'package.lock') -Destination $folder
    $folder
}

# Builds a trial program from a copy outside the repository, so that it is a project of its own. It gets copies of the
# packages that workspaces.json names for it, and $Change can change the copies first.
function Build-Trial([string]$Name, [scriptblock]$Change = {}) {
    $Packages = @(if ($Workspaces.ContainsKey($Name)) { $Workspaces[$Name].packages })
    $folder = Join-Path $Work $Name
    if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder -Recurse -Force }
    if ($Packages) {
        New-Item -ItemType Directory -Force -Path (Join-Path $folder 'pkg') | Out-Null
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $Name) -Destination (Join-Path $folder 'trial') -Recurse
        foreach ($package in $Packages) { Copy-Item -LiteralPath (Join-Path $Root "pkg/$package") -Destination (Join-Path $folder 'pkg') -Recurse }
        & $Change $folder
        Set-Content -LiteralPath (Join-Path $folder 'workspace.blood') -Value "Workspace { toolchain: `"$BloodVersion`", members: [`"trial`", `"pkg/*`"] }" -Encoding utf8NoBOM
        Copy-Item -LiteralPath (Join-Path $Root 'package.lock') -Destination $folder
        $run = Invoke-Tool 'blood' @('pkg', 'lock') 180 "lock $Name" $folder
        if ($run.Code -ne 0) { Add-Run "lock the packages of '$Name'" $run; return $null }
    } else {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $Name) -Destination $folder -Recurse
    }
    $exe = Join-Path $folder "trial$Name.exe"
    $build = { Invoke-Tool 'blood' @('build', '--release', "trial$Name.main", '-o', $exe) 420 "build $Name" $folder }
    $run = & $build
    if ($run.Text -match 'failed to download native archive') {
        Add-Result 'no' 'Blood downloads AWS-LC by itself' (Get-Gist $run) $run.Log
        $slot = Join-Path $env:BLOOD_PKG_CACHE "native/$AwslcSum"
        New-Item -ItemType Directory -Force -Path $slot | Out-Null
        Copy-Item -Path (Join-Path (Get-Awslc $Work) '*') -Destination $slot -Recurse -Force
        [System.IO.File]::WriteAllText((Join-Path $slot '.archive-sha256'), "$AwslcSum`n")
        $run = & $build
    }
    Add-Run "build the program '$Name'" $run
    if ($run.Code -ne 0) { return $null }
    Add-Measure "the program '$Name'" $exe
    $exe
}

function Invoke-InstallPart {
    Ask 'the runner' {
        $os = Get-CimInstance Win32_OperatingSystem
        $gpu = @(Get-CimInstance Win32_VideoController | ForEach-Object Name) -join ', '
        Add-Result 'note' 'the runner' "$($os.Caption) $($os.Version), $([Environment]::ProcessorCount) processors, graphics: $gpu"
        foreach ($tool in 'clang', 'lld-link', 'cmake') {
            $found = Get-Command $tool -ErrorAction SilentlyContinue
            $version = if ($found) { ((& $found.Source --version) | Select-Object -First 1) + ", $($found.Source)" } else { 'not on PATH' }
            Add-Result 'note' "$tool on the runner" $version
        }
    }
    Ask 'install Blood' {
        $home2 = Join-Path $Work 'blood'
        Add-Run "download Blood $BloodVersion, check it, and run its own installer" (Invoke-Tool 'pwsh' @('-NoProfile', '-File',
                (Join-Path $Root 'packaging/windows/install-blood.ps1'), $home2) 240 'install')
        $bin = Join-Path $home2 'bin'
        $version = Invoke-Tool (Join-Path $bin 'blood.exe') @('--version') 120 'version'
        Add-Result $(if ($version.Text -match [regex]::Escape("blood $BloodVersion")) { 'yes' } else { 'no' }) 'Blood starts' $version.Text $version.Log
    }
}

function Invoke-PackagesPart {
    Ask 'the whole workspace' {
        Add-Run 'get the packages in the lock file' (Invoke-Tool 'blood' @('pkg', 'fetch') 180 'fetch' $Root)
        Add-Run 'blood check, all of it' (Invoke-Tool 'blood' @('check') 300 'check' $Root)
        Add-Run 'blood lint' (Invoke-Tool 'blood' @('lint') 180 'lint' $Root)
    }
    # A second workspace without the acceptance suites, so that Haemoglobin cannot get in the way.
    $copy = Join-Path $Work 'packages'
    Ask 'a workspace of our own packages' {
        [void](New-Workspace 'packages')
        # The tests of bd.curl link it.
        if (Get-CurlLibrary $Work 'awslc') { Use-OurCurl $copy $Work }
        else { Add-Result 'unknown' 'unit tests of pkg/curl' "there is no libcurl: the part 'curl' has to run first" }
        Add-Run 'lock our own packages alone' (Invoke-Tool 'blood' @('pkg', 'lock') 180 'lock' $copy)
    }
    foreach ($folder in Get-ChildItem -Path (Join-Path $copy 'pkg/*'), (Join-Path $copy 'plugins/*'), (Join-Path $copy 'apps/*') -Directory) {
        $name = "$($folder.Parent.Name)/$($folder.Name)"
        Ask $name {
            $run = Invoke-Tool 'blood' @('check', $name) 180 "check $name" $copy
            if ($run.Text -match 'no matching definitions') { Add-Result 'note' $name 'it is still empty'; return }
            Add-Run "${name}: check" $run
            foreach ($engine in 'default', 'native') {
                $extra = if ($engine -eq 'native') { @('--engine', 'native') } else { @() }
                $run = Invoke-Tool 'blood' (@('test', $name) + $extra) 240 "test $name $engine" $copy
                if ($run.Text -match 'unknown test target|no matching tests') { Add-Result 'note' "${name}: unit tests" 'it has none yet'; break }
                # Tests that need the VM are refused by the native engine on every platform.
                $other = @($run.Text -split "`r?`n" | Where-Object { $_ -match '^refused' -and $_ -notmatch 'use --engine vm' })
                $good = $run.Code -eq 0 -or ($run.Text -match 'failed=0 ' -and -not $run.Late -and $other.Count -eq 0)
                Add-Result $(if ($good) { 'yes' } else { 'no' }) "${name}: unit tests, $engine engine" (Get-Gist $run) $run.Log
            }
        }
    }
    Ask 'fake host' {
        $exe = Join-Path $Work 'fakehost.exe'
        $run = Invoke-Tool 'blood' @('build', '--release', 'bd.fakehost.main', '-o', $exe) 300 'build fakehost' $copy
        Add-Run 'build the fake host' $run
        if ($run.Code -ne 0) { return }
        Add-Measure 'the fake host' $exe
        $server = Start-Tool $exe
        try {
            $answer = $null
            foreach ($i in 1..20) {
                try { $answer = Invoke-WebRequest -Uri 'http://127.0.0.1:8080/files/100000/trial' -TimeoutSec 5 -SkipHttpErrorCheck; break }
                catch { Start-Sleep -Milliseconds 500 }
            }
            $detail = if ($answer) { "status $($answer.StatusCode), $($answer.RawContentLength) bytes" } else { 'no connection' }
            Add-Result $(if ($answer -and $answer.StatusCode -eq 200) { 'yes' } else { 'no' }) 'a server written in Blood answers' $detail
        } finally {
            $server.Process.Kill($true)
            [void](Wait-Tool $server 10 'run fakehost')
        }
    }
}

# A second user for a moment, to see what the private things refuse. The password is made here and
# never written anywhere.
function New-SecondUser {
    $bytes = [byte[]]::new(24)
    [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    $password = ConvertTo-SecureString ('aA1!' + [Convert]::ToBase64String($bytes)) -AsPlainText -Force
    New-LocalUser -Name 'bd-trial' -Password $password -AccountNeverExpires | Out-Null
    Add-LocalGroupMember -SID 'S-1-5-32-545' -Member 'bd-trial' -ErrorAction SilentlyContinue
    [pscredential]::new("$env:COMPUTERNAME\bd-trial", $password)
}

# The exit code of a program that the second user runs, or $null if it could not be started.
function Invoke-SecondUser([pscredential]$User, [string]$File, [string[]]$Arguments) {
    $folder = Split-Path -Parent $File
    $process = Start-Process -FilePath $File -ArgumentList $Arguments -Credential $User -LoadUserProfile -WorkingDirectory $folder -WindowStyle Hidden -PassThru
    # Without this, .NET forgets the exit code.
    [void]$process.Handle
    if (-not $process.WaitForExit(30000)) { $process.Kill(); throw 'the second user''s program did not end' }
    $process.ExitCode
}

function Invoke-ProgramsPart {
    # In the user's own folder, because its permissions are what protects the app's state.
    $state = Join-Path $env:LOCALAPPDATA 'bdownloader-trial'
    Remove-Item -LiteralPath $state -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force -Path $state | Out-Null

    Ask 'files' {
        $exe = Build-Trial 'files'
        if (-not $exe) { return }
        Add-Reported 'files' (Invoke-Tool $exe @($state) 120 'run files')
        # The first two fail with Blood alone, which is why the app has bd.windows.PatientDisk. The part 'parts' tries that.
        foreach ($case in @(
                @{ Share = [System.IO.FileShare]::Read; Ms = -1; As = 'note'; Question = 'Blood alone saves over a file that another program keeps open' },
                @{ Share = [System.IO.FileShare]::Read; Ms = 1000; As = 'note'; Question = 'Blood alone saves over a file that another program has open for a second' },
                @{ Share = [System.IO.FileShare]'ReadWrite, Delete'; Ms = -1; As = 'answer'; Question = 'save over a file that another program keeps open and shares' })) {
            $file = Join-Path $state 'busy.json'
            Set-Content -LiteralPath $file -Value 'one'
            Remove-Item -LiteralPath (Join-Path $state 'busy.json.tmp') -Force -ErrorAction SilentlyContinue
            $handle = [System.IO.File]::Open($file, 'Open', 'Read', $case.Share)
            try {
                $tool = Start-Tool $exe @('busy', $state, $case.Question, $case.As)
                if ($case.Ms -ge 0) { Start-Sleep -Milliseconds $case.Ms; $handle.Dispose() }
                Add-Reported 'files' (Wait-Tool $tool 60 'run files busy')
            } finally { $handle.Dispose() }
        }
        $private = Join-Path $state 'private'
        $rules = Invoke-Tool 'icacls.exe' @($private, (Join-Path $private 'secrets.json')) 30 'permissions'
        $names = @((Get-Acl -LiteralPath (Join-Path $private 'secrets.json')).Access | ForEach-Object { "$($_.IdentityReference)" } | Sort-Object -Unique)
        Add-Result 'note' 'who may open a private file (mode 0600)' ($names -join ', ') $rules.Log
    }

    Ask 'child' {
        $exe = Build-Trial 'child'
        if (-not $exe) { return }
        Add-Reported 'child' (Invoke-Tool $exe @() 120 'run child')
        # The app itself is killed. Does its worker go too?
        $info = [System.Diagnostics.ProcessStartInfo]::new($exe)
        $info.ArgumentList.Add('parent')
        $info.UseShellExecute = $false
        $info.RedirectStandardOutput = $true
        $app = [System.Diagnostics.Process]::Start($info)
        $line = $app.StandardOutput.ReadLineAsync()
        if (-not $line.Wait(15000)) { $app.Kill($true); throw 'the program did not name its worker' }
        $worker = [int]$line.Result
        $before = [bool](Get-Process -Id $worker -ErrorAction SilentlyContinue)
        $app.Kill()
        Start-Sleep -Seconds 3
        $left = Get-Process -Id $worker -ErrorAction SilentlyContinue
        if ($left) { $left.Kill() }
        Add-Result $(if ($before -and -not $left) { 'yes' } else { 'no' }) 'a worker ends when the app is killed' "it ran before: $before; it ran after: $([bool]$left)"
    }

    $public = Join-Path $env:PUBLIC 'bdownloader-trial'
    New-Item -ItemType Directory -Force -Path $public | Out-Null
    $second = $null
    try { $second = New-SecondUser } catch { Add-Result 'unknown' 'a second user for the tests' $_.Exception.Message }
    try {
        Ask 'pipe' {
            $exe = Build-Trial 'pipe'
            if (-not $exe) { return }
            Add-Reported 'pipe' ([pscustomobject]@{ Code = 0; Late = $false; Log = ''; Text = (Invoke-Tool $exe @() 30 'run pipe').Text })
            Copy-Item -LiteralPath $exe -Destination $public -Force
            $client = Join-Path $public 'trialpipe.exe'
            $code = @{}
            foreach ($kind in 'private', 'everyone') {
                $server = Start-Tool $exe @('serve', $kind, '45')
                try {
                    Start-Sleep -Seconds 2
                    $code["$kind-me"] = (Invoke-Tool $exe @('ask', $kind) 20 "pipe $kind").Code
                    if ($second) { $code["$kind-other"] = Invoke-SecondUser $second $client @('ask', $kind) }
                    $squat = Invoke-Tool $exe @('serve', $kind, '1') 20 "pipe $kind taken"
                    $code["$kind-squat"] = $squat.Code
                } finally {
                    if (-not $server.Process.HasExited) { $server.Process.Kill($true) }
                    [void](Wait-Tool $server 10 "pipe $kind server")
                }
            }
            $yes = { param($good) if ($good) { 'yes' } else { 'no' } }
            Add-Result (& $yes ($code['private-me'] -eq 0)) 'the command line reaches the app through a named pipe' "code $($code['private-me'])"
            Add-Result (& $yes ($code['private-squat'] -ne 0)) 'nobody can take the pipe''s name while the app runs' "code $($code['private-squat'])"
            if ($second -and $code['everyone-other'] -eq 0) {
                Add-Result (& $yes ($code['private-other'] -eq 5)) 'another user is refused' "code $($code['private-other']); 5 is 'access denied'. The same user does reach a pipe for everyone."
            } else {
                Add-Result 'unknown' 'another user is refused' "the control failed: a pipe for everyone gave the second user code $($code['everyone-other'])"
            }
        }
        Ask 'secret' {
            $exe = Build-Trial 'secret'
            if (-not $exe) { return }
            $file = Join-Path $public 'sealed.bin'
            Add-Reported 'secret' (Invoke-Tool $exe @($file) 60 'run secret')
            Copy-Item -LiteralPath $exe -Destination $public -Force
            $mine = (Invoke-Tool $exe @('open', $file) 30 'open secret').Code
            if ($second) {
                $other = Invoke-SecondUser $second (Join-Path $public 'trialsecret.exe') @('open', $file)
                # 4 means that the program ran and Windows refused.
                $answer = if ($mine -eq 0 -and $other -eq 4) { 'yes' } elseif ($other -eq 0) { 'no' } else { 'unknown' }
                Add-Result $answer 'another user cannot open the encrypted file' "this user: code $mine, the other user: code $other"
            }
        }
    } finally {
        if ($second) { try { Remove-LocalUser -Name 'bd-trial' } catch { Write-Host "could not remove the second user: $($_.Exception.Message)" } }
        Remove-Item -LiteralPath $public, $state -Recurse -Force -ErrorAction SilentlyContinue
    }

    Ask 'https' {
        $exe = Build-Trial 'https'
        if (-not $exe) { return }
        Add-Reported 'https' (Invoke-Tool $exe @('https://github.com/robots.txt', 'https://api.github.com/zen') 120 'run https')
    }
}

# One question with yes or no for an answer.
function Add-Check([bool]$Good, [string]$Question, [string]$Detail, [string]$Log = '') {
    Add-Result $(if ($Good) { 'yes' } else { 'no' }) $Question $Detail $Log
}

function New-TrialZip([string]$File, [string[]]$Names) {
    Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::Open($File, 'Create')
    try {
        foreach ($name in $Names) {
            $writer = [System.IO.StreamWriter]::new($zip.CreateEntry($name).Open())
            try { $writer.Write("the text of $name") } finally { $writer.Dispose() }
        }
    } finally { $zip.Dispose() }
}

# Our own packages, with the layers that the app gets on Windows.
# The root of a drive that Windows is not on, or else its own.
function Get-OtherDrive {
    $drives = @([System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -and $_.IsReady -and $_.DriveFormat -eq 'NTFS' -and $_.AvailableFreeSpace -gt 1GB })
    $other = $drives | Where-Object { $_.Name -ne "$env:SystemDrive\" } | Select-Object -First 1
    if ($other) { return $other.Name }
    Add-Result 'note' 'another drive' 'the machine has none, so the folders are on the one of Windows'
    "$env:SystemDrive\"
}

# What the app writes beside a file from the internet, and what a file has.
$FromInternet = "[ZoneTransfer]`r`nZoneId=3`r`n"
function Get-Mark([string]$File) { Get-Content -LiteralPath $File -Stream 'Zone.Identifier' -Raw -ErrorAction SilentlyContinue }

function Invoke-PartsPart {
    $script:partsExe = $null
    Ask 'build the parts' {
        $script:partsExe = Build-Trial 'parts'
    }
    $exe = $script:partsExe
    if (-not $exe) { return }
    # The place and the name of the app's own folder, with its permissions. A runner has none of the app's.
    $data = Join-Path $env:LOCALAPPDATA 'bDownloader'
    if (Test-Path -LiteralPath $data) { Add-Result 'unknown' 'the parts' "$data is already there, and this test would delete it"; return }
    $files = Join-Path $Work 'parts-files'
    New-Item -ItemType Directory -Force -Path $files | Out-Null
    $public = Join-Path $env:PUBLIC 'bdownloader-parts'
    New-Item -ItemType Directory -Force -Path $public | Out-Null
    $second = $null
    try { $second = New-SecondUser } catch { Add-Result 'unknown' 'a second user for the parts' $_.Exception.Message }
    try {
        Ask 'the parts in one process' { Add-Reported 'parts' (Invoke-Tool $exe @('all', $data) 120 'run parts') }

        Ask 'the credentials' {
            $mine = (Invoke-Tool $exe @('get', $data) 30 'get credentials').Code
            Add-Check ($mine -eq 0) 'another process of the user can read the credentials' "code $mine"
            if ($second) {
                Copy-Item -LiteralPath $exe -Destination $public -Force
                Copy-Item -LiteralPath (Join-Path $data 'credentials') -Destination $public -Recurse -Force
                $other = Invoke-SecondUser $second (Join-Path $public 'trialparts.exe') @('get', $public)
                # 4 means that the program ran and Windows refused.
                $answer = if ($mine -eq 0 -and $other -eq 4) { 'yes' } elseif ($other -eq 0) { 'no' } else { 'unknown' }
                Add-Result $answer 'a copy of the credentials is useless to another user' "the other user: code $other"
            }
        }

        Ask 'the pipe' {
            $run = Invoke-Tool $exe @('ask', $data, 'hello') 20 'ask nobody'
            Add-Check ($run.Code -eq 3) 'a command notices that no app runs' "code $($run.Code)" $run.Log
            $server = Start-Tool $exe @('serve', $data, '40')
            try {
                Start-Sleep -Seconds 2
                $run = Invoke-Tool $exe @('ask', $data, 'hello') 20 'ask the app'
                Add-Check ($run.Code -eq 0) 'a command gets the whole answer of the app' "code $($run.Code), $($run.Text)" $run.Log
                $run = Invoke-Tool $exe @('ask', $data.ToUpperInvariant(), 'hello') 20 'ask the app in capitals'
                Add-Check ($run.Code -eq 0) 'the same folder in other letter case leads to the same app' "code $($run.Code)" $run.Log
                # Eight commands at once. The app answers one after the other.
                $many = @(1..8 | ForEach-Object { Start-Tool $exe @('ask', $data, "hello$_") })
                $codes = @($many | ForEach-Object { (Wait-Tool $_ 30 'ask at once').Code })
                Add-Check (@($codes | Where-Object { $_ -ne 0 }).Count -eq 0) 'eight commands at once all get their own answer' "codes $($codes -join ', ')"
                $run = Invoke-Tool $exe @('serve', $data, '1') 20 'a second app'
                Add-Check ($run.Text -match 'in use') 'a second app on the folder ends' $run.Text $run.Log
            } finally {
                if (-not $server.Process.HasExited) { $server.Process.Kill($true) }
                [void](Wait-Tool $server 10 'serve')
            }
            # Killed, so nothing was given back by the app itself.
            $run = Invoke-Tool $exe @('serve', $data, '1') 20 'the app after a kill'
            Add-Check ($run.Text -match 'served') 'after a kill the next app has the folder and the pipe' $run.Text $run.Log
        }

        Ask 'saving' {
            $run = Invoke-Tool $exe @('save', $data) 30 'save'
            Add-Check ($run.Code -eq 0) 'the list of downloads is saved' $run.Text $run.Log
            foreach ($case in @(
                    @{ Ms = 1000; Code = 0; Question = 'saving waits for a program that has the list open for a second' },
                    @{ Ms = -1; Code = 1; Question = 'saving says so after 2 seconds if a program keeps the list open' })) {
                $handle = [System.IO.File]::Open((Join-Path $data 'downloads.json'), 'Open', 'Read', 'Read')
                try {
                    $tool = Start-Tool $exe @('save', $data)
                    if ($case.Ms -ge 0) { Start-Sleep -Milliseconds $case.Ms; $handle.Dispose() }
                    $run = Wait-Tool $tool 30 'save over an open file'
                    Add-Check ($run.Code -eq $case.Code) $case.Question $run.Text $run.Log
                } finally { $handle.Dispose() }
            }
        }

        Ask 'archives' {
            $deep = (@('a-folder-with-a-name-of-forty-characters') * 8) -join '/'
            New-TrialZip (Join-Path $files 'good.zip') @('a/b.txt', 'c.txt')
            New-TrialZip (Join-Path $files 'device.zip') @('a.txt', 'NUL.txt')
            New-TrialZip (Join-Path $files 'stream.zip') @('a.txt', 'a.txt:b')
            New-TrialZip (Join-Path $files 'case.zip') @('Read.txt', 'read.TXT')
            New-TrialZip (Join-Path $files 'long.zip') @("$deep/file.txt")
            $seven = Join-Path $env:ProgramFiles '7-Zip\7z.exe'
            $want = [ordered]@{
                'good.zip' = 'Unpacked'; 'long.zip' = 'Unpacked'; 'device.zip' = 'UnsafeName'; 'stream.zip' = 'UnsafeName'; 'case.zip' = 'SameName'
            }
            if (Test-Path -LiteralPath $seven) {
                $inside = New-Item -ItemType Directory -Force -Path (Join-Path $files 'inside/folder')
                Set-Content -LiteralPath (Join-Path $inside 'file.txt') -Value 'x'
                $run = Invoke-Tool $seven @('a', (Join-Path $files 'seven.7z'), (Join-Path $files 'inside')) 30 'make a 7z'
                if ($run.Code -eq 0) { $want['seven.7z'] = 'Unpacked' }
            } else { Add-Result 'note' '7-Zip on the runner' "not at $seven, so only what the app says without it is tried" }
            if (-not $want.Contains('seven.7z')) {
                Copy-Item -LiteralPath (Join-Path $files 'good.zip') -Destination (Join-Path $files 'seven.7z')
                $want['seven.7z'] = 'NeedsSevenZip'
            }
            foreach ($name in $want.Keys) {
                $run = Invoke-Tool $exe @('unpack', $files, $name) 60 "unpack $name"
                Add-Check ($run.Text -match $want[$name]) "the archive $name ends as $($want[$name])" $run.Text $run.Log
            }
        }

        Ask 'folders that the user chooses' {
            $there = Join-Path (Get-OtherDrive) 'bdownloader-trial'
            try {
                $run = Invoke-Tool $exe @('folder', "$there\new films") 30 'choose a folder on another drive'
                Add-Check ($run.Text -match ': it can be used' -and (Test-Path -LiteralPath "$there\new films")) 'a folder on another drive can be chosen, and is made' $run.Text.Trim() $run.Log
                # This computer as a server, with the share that Windows makes for administrators.
                $share = "\\localhost\$($there.Replace(':', '$'))\share"
                $run = Invoke-Tool $exe @('folder', $share) 60 'choose a folder on a server'
                Add-Check ($run.Text -match ': it can be used' -and (Test-Path -LiteralPath "$there\share")) 'a folder on a server can be chosen' $run.Text.Trim() $run.Log
                foreach ($bad in 'films', '\films', "$there\NUL", "$there\a:b", "\\?\$there\x", "\\.\$there\x", "\\.\pipe\x") {
                    $run = Invoke-Tool $exe @('folder', $bad) 30 'choose a bad folder'
                    Add-Check ($run.Text -match 'is not a full path|does not allow') "the folder $bad is refused" $run.Text.Trim() $run.Log
                }
                $deep = "$there\new films\$('long-name-' * 12)\$('long-name-' * 12)"
                [void](New-Item -ItemType Directory -Force -Path $deep)
                $marks = [ordered]@{
                    'a file' = "$there\new films\made-up.exe", "$there\new films\made-up.exe"
                    'a file on a server' = "$share\made-up.exe", "$there\share\made-up.exe"
                    'a file with a path of more than 260 characters' = "$deep\made-up.exe", "$deep\made-up.exe"
                }
                foreach ($what in $marks.Keys) {
                    $as, $file = $marks[$what]
                    $run = Invoke-Tool $exe @('mark', $as) 30 "mark $what"
                    # PowerShell cannot read the streams of a file with a long path. The mark goes along to a short one.
                    $short = "$there\read.exe"
                    [System.IO.File]::Move($file, $short, $true)
                    $file = $short
                    # What Windows itself lists beside the content.
                    $streams = @(Get-Item -LiteralPath $file -Stream * -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Stream) $($_.Length)" }) -join ', '
                    Add-Check ((Get-Mark $file) -ceq $FromInternet) "$what is marked as one from the internet, also after it was renamed" "$($run.Text.Trim()); streams: $streams; content: $(Get-Mark $file)" $run.Log
                }
            } finally { Remove-Item -LiteralPath $there -Recurse -Force -ErrorAction SilentlyContinue }
        }

        Ask 'a crash' {
            $file = Join-Path $files 'crash.txt'
            $run = Invoke-Tool $exe @('crash', $file) 30 'crash'
            for ($i = 0; $i -lt 20 -and -not (Test-Path -LiteralPath $file); $i++) { Start-Sleep -Milliseconds 250 }
            $heard = if (Test-Path -LiteralPath $file) { Get-Content -Raw -LiteralPath $file } else { 'nothing' }
            Add-Check ($heard -match 'blood trap: ') 'another process hears how the app crashed' $heard $run.Log
            Add-Check ($run.Text -match 'blood trap: ') 'the words of a crash still go where they went before' "code $($run.Code)" $run.Log
        }

        # The last one, because nothing is left after it.
        Ask 'deleting all app data' {
            $handle = [System.IO.File]::Open((Join-Path $data 'downloads.json'), 'Open', 'Read', 'Read')
            try {
                $run = Invoke-Tool $exe @('erase', $HOME, $data) 60 'erase with an open file'
                Add-Check ($run.Text -match 'Not everything was deleted') 'deletion says so if a program keeps a file open' $run.Text $run.Log
            } finally { $handle.Dispose() }
            $run = Invoke-Tool $exe @('next', $HOME, $data) 60 'the next start'
            Add-Check ($run.Text.Trim() -eq 'done') 'the next start finishes the deletion, with the app''s own claim still open' $run.Text $run.Log
            $left = if (Test-Path -LiteralPath $data) { @(Get-ChildItem -LiteralPath $data -Recurse -Force | ForEach-Object FullName) -join ', ' } else { 'the folder is gone' }
            Add-Check (-not (Test-Path -LiteralPath $data)) 'nothing is left of the app''s folder' $left
        }
    } finally {
        if ($second) { try { Remove-LocalUser -Name 'bd-trial' } catch { Write-Host "could not remove the second user: $($_.Exception.Message)" } }
        Remove-Item -LiteralPath $public, $data -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Save-Picture([IntPtr]$Window, [string]$Name) {
    $box = [Trial.Win+Rect]::new()
    [void][Trial.Win]::GetWindowRect($Window, [ref]$box)
    $width = $box.Right - $box.Left
    $height = $box.Bottom - $box.Top
    if ($width -le 0 -or $height -le 0) { Add-Result 'no' "picture $Name" "the window measures $width x $height"; return }
    foreach ($way in 'screen', 'window') {
        Ask "picture of the $way, $Name" {
            $bitmap = [System.Drawing.Bitmap]::new($width, $height)
            $canvas = [System.Drawing.Graphics]::FromImage($bitmap)
            try {
                if ($way -eq 'screen') { $canvas.CopyFromScreen($box.Left, $box.Top, 0, 0, $bitmap.Size) }
                else {
                    $dc = $canvas.GetHdc()
                    # 2 also draws what the graphics card made.
                    try { [void][Trial.Win]::PrintWindow($Window, $dc, 2) } finally { $canvas.ReleaseHdc($dc) }
                }
                $colours = [System.Collections.Generic.HashSet[int]]::new()
                # Below the title bar, so that an empty window does not pass.
                for ($y = 60; $y -lt $height - 10; $y += 3) {
                    for ($x = 10; $x -lt $width - 10; $x += 3) { [void]$colours.Add($bitmap.GetPixel($x, $y).ToArgb()) }
                }
                $file = "$Name-$way.png"
                $bitmap.Save((Join-Path $Out $file), [System.Drawing.Imaging.ImageFormat]::Png)
                Add-Result $(if ($colours.Count -gt 10) { 'yes' } else { 'no' }) "the window is drawn, seen from the $way ($Name)" "$file, $width x $height, $($colours.Count) colours"
            } finally { $canvas.Dispose(); $bitmap.Dispose() }
        }
    }
}

function Initialize-Pictures {
    Add-Type -AssemblyName System.Drawing
    Add-Type -Namespace Trial -Name Win -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect box);
[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr canvas, uint flags);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
'@
    [void][Trial.Win]::SetProcessDPIAware()
}

function Invoke-WindowPart {
    Initialize-Pictures
    $script:windowExe = $null
    Ask 'build the window' { $script:windowExe = Build-Trial 'window' }
    $exe = $script:windowExe
    if (-not $exe) { return }
    foreach ($renderer in 'default', 'warp') {
        Ask "window, $renderer renderer" {
            if ($renderer -eq 'warp') { $env:BLOOD_UI_FORCE_WARP = '1' }
            $tool = Start-Tool $exe @('40')
            try {
                $window = [IntPtr]::Zero
                for ($i = 0; $i -lt 60 -and -not $tool.Process.HasExited -and $window -eq [IntPtr]::Zero; $i++) {
                    Start-Sleep -Milliseconds 500
                    $tool.Process.Refresh()
                    $window = $tool.Process.MainWindowHandle
                }
                $open = $window -ne [IntPtr]::Zero
                Add-Result $(if ($open) { 'yes' } else { 'no' }) "a window opens, $renderer renderer" $(if ($open) { "after about $($i * 500) ms" } else { "ended: $($tool.Process.HasExited)" })
                if ($open) {
                    [void][Trial.Win]::SetForegroundWindow($window)
                    Start-Sleep -Seconds 3
                    Save-Picture $window $renderer
                    Ask "screen reader, $renderer renderer" {
                        Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
                        $top = [System.Windows.Automation.AutomationElement]::FromHandle($window)
                        $all = @($top.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition))
                        $seen = @($all | ForEach-Object { "$($_.Current.Name) [$($_.Current.ControlType.ProgrammaticName -replace '^ControlType\.', '')]" })
                        $add = $all | Where-Object { $_.Current.Name -eq 'Add' } | Select-Object -First 1
                        Add-Result $(if ($add) { 'yes' } else { 'no' }) "a screen reader finds the controls, $renderer renderer" (($seen | Select-Object -First 15) -join '; ')
                        if ($add) { $add.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); Start-Sleep -Seconds 1 }
                    }
                    $tool.Process.Refresh()
                    Add-Result 'note' "memory of the window, $renderer renderer" ('{0:n0} MB' -f ($tool.Process.PeakWorkingSet64 / 1MB))
                }
            } finally {
                $run = Wait-Tool $tool 60 "run window $renderer"
                Add-Result $(if ($run.Code -eq 0) { 'yes' } else { 'no' }) "the window closes by itself, $renderer renderer" "$($run.Text.Trim()) (code $($run.Code))" $run.Log
                $env:BLOOD_UI_FORCE_WARP = ''
            }
        }
    }
}

function Invoke-CurlPart {
    Ask 'libcurl source' {
        $source = Get-CurlSource $Work
        Add-Result 'yes' 'download curl, check it and unpack it' (Split-Path -Leaf $source)
        Copy-Item -LiteralPath (Join-Path $source 'COPYING') -Destination (Join-Path $Out 'curl-licence.txt')
        Copy-Item -Path (Join-Path (Get-Awslc $Work) 'licenses/*aws-lc') -Destination $Out
    }
    foreach ($tls in 'awslc', 'schannel') {
        Ask "libcurl with $tls" {
            $run = Invoke-Tool 'cmake' (Get-CurlOptions $Work $tls) 300 "configure $tls"
            Add-Run "configure libcurl with $tls" $run
            if ($run.Code -ne 0) { return }
            $run = Invoke-Tool 'cmake' @('--build', (Get-CurlBuild $Work $tls), '--config', 'Release', '--parallel') 420 "build $tls"
            Add-Run "build libcurl with $tls" $run
            $lib = Get-CurlLibrary $Work $tls
            if (-not $lib) { return }
            Add-Result 'note' "size of the libcurl library with $tls" ('{0:n2} MB' -f ($lib.Length / 1MB))
            $exe = Join-Path $Work "probe-$tls.exe"
            $run = Invoke-Tool 'clang' (Get-CurlProgram $Work $tls (Join-Path $PSScriptRoot 'curl/probe.c') $exe) 120 "link $tls"
            Add-Run "link a program with libcurl and $tls" $run
            if ($run.Code -ne 0) { return }
            Add-Measure "a program with libcurl and $tls" $exe
            Add-Reported "libcurl with $tls" (Invoke-Tool $exe @($tls) 90 "run $tls")
        }
    }
    Ask 'our shim' {
        $object = Join-Path $Work 'shim.obj'
        $run = Invoke-Tool 'clang' @('-std=c11', '-DCURL_STATICLIB', '-c', '-I', (Join-Path (Get-CurlSource $Work) 'include'), (Join-Path $Root 'pkg/curl/shim.c'), '-o', $object) 60 'shim'
        Add-Run 'pkg/curl/shim.c compiles as it is' $run
    }
    Ask 'our curl package' {
        if (-not (Get-CurlLibrary $Work 'awslc')) { Add-Result 'unknown' 'our curl package' 'there is no libcurl with AWS-LC to link'; return }
        $exe = Build-Trial 'transfer' {
            param($folder)
            Use-OurCurl $folder $Work
        }
        if (-not $exe) { return }
        $roots = Join-Path $Work 'roots.pem'
        $pem = Get-ChildItem Cert:\LocalMachine\Root, Cert:\LocalMachine\AuthRoot | Sort-Object Thumbprint -Unique | ForEach-Object { $_.ExportCertificatePem() }
        Set-Content -LiteralPath $roots -Value ($pem -join "`n") -Encoding utf8NoBOM
        Add-Result 'note' "certificates in Windows' store" "$(@($pem).Count)"
        # It takes connections and never answers.
        $silent = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
        $silent.Start(64)
        try {
            $port = $silent.LocalEndpoint.Port
            Add-Reported 'transfer' (Invoke-Tool $exe @($roots, 'https://github.com/robots.txt', "http://127.0.0.1:$port/") 120 'run transfer')
        } finally { $silent.Stop() }
    }
}

# The app itself. It needs the libcurl of the part 'curl', and the folder of this user for its data, which it deletes.
function Invoke-AppPart {
    $folder = Join-Path $Work 'app'
    if (-not (Get-CurlLibrary $Work 'awslc')) {
        Add-Result 'unknown' 'the app' 'there is no libcurl with AWS-LC to link'
        return
    }
    $script:appExe = $null
    Ask 'build the app' {
        [void](New-Workspace 'app')
        if (-not (Add-Engine (Join-Path $folder 'pkg/wasm'))) { return }
        $exe = Join-Path $folder 'bdownloader.exe'
        $run = Invoke-Tool 'pwsh' @('-NoProfile', '-File', (Join-Path $Root 'packaging/windows/build.ps1'),
            '-Workspace', $folder, '-Work', $Work, '-Program', $exe) 700 'build the app'
        Add-Run 'the app builds' $run
        if ($run.Code -ne 0) { return }
        $script:appExe = $exe
        $script:extraDlls = $null
        Add-Measure 'the app' $exe
        if ($null -ne $script:extraDlls) { Add-Check ($script:extraDlls.Count -eq 0) 'the app needs no DLL that Windows may not have' ($script:extraDlls -join ', ') }
    }
    $exe = $script:appExe
    if (-not $exe) { return }
    $data = Join-Path $env:LOCALAPPDATA 'bdownloader'
    Ask 'commands without the app' {
        $run = Invoke-Tool $exe @('--help') 30 'app help'
        Add-Check ($run.Code -eq 0 -and $run.Text -match '(?m)^Usage: bdownloader') '`--help` says how to use it' "code $($run.Code)" $run.Log
        $run = Invoke-Tool $exe @('status') 30 'app status alone'
        Add-Check ($run.Code -eq 3) 'a command says that no app is running' "$($run.Text.Trim()) (code $($run.Code))" $run.Log
        $run = Invoke-Tool $exe @('plugin', 'check', (Join-Path $Root 'docker/pluginfiles/kept/sdk-1.0.wasm')) 30 'app plugin check'
        Add-Check ($run.Code -eq 0 -and $run.Text -match 'SDK:\s+1\.0') 'the program beside it reads a plugin file' "$($run.Text.Trim()) (code $($run.Code))" $run.Log
    }
    Ask 'the app and its window' {
        $tool = Start-Tool $exe
        try {
            $window = [IntPtr]::Zero
            for ($i = 0; $i -lt 60 -and -not $tool.Process.HasExited -and $window -eq [IntPtr]::Zero; $i++) {
                Start-Sleep -Milliseconds 500
                $tool.Process.Refresh()
                $window = $tool.Process.MainWindowHandle
            }
            Add-Check ($window -ne [IntPtr]::Zero) 'the app opens its window' "after about $($i * 500) ms, ended: $($tool.Process.HasExited)"
            if ($tool.Process.HasExited) { return }
            Start-Sleep -Seconds 3
            if ($window -ne [IntPtr]::Zero) { Initialize-Pictures; [void][Trial.Win]::SetForegroundWindow($window); Save-Picture $window 'app' }
            $run = Invoke-Tool $exe @('status') 30 'app status'
            Add-Check ($run.Code -eq 0) 'a command gets an answer from the app' "$($run.Text.Trim()) (code $($run.Code))" $run.Log
            $run = Invoke-Tool $exe @('add', 'https://example.com/a.bin') 30 'app add'
            Add-Check ($run.Code -eq 0) 'a command adds a link' "$($run.Text.Trim()) (code $($run.Code))" $run.Log
            $run = Invoke-Tool $exe @('https://example.com/b.bin') 30 'app second start'
            Start-Sleep -Seconds 2
            $status = Invoke-Tool $exe @('status') 30 'app status later'
            Add-Check ($run.Code -eq 0 -and $status.Text -match 'link grabber: 2') 'a second start gives its link to the first' "$($status.Text.Trim()) (code $($run.Code))" $run.Log
            $before = $tool.Process.TotalProcessorTime
            Start-Sleep -Seconds 10
            $tool.Process.Refresh()
            $used = ($tool.Process.TotalProcessorTime - $before).TotalMilliseconds
            # 3,188 ms when the window looked for news 5 times a second and drew itself each time, in software.
            Add-Check ($used -le 200) 'the app needs next to nothing while nobody uses it' ('{0:n0} ms of processor time in 10 s, {1:n0} MB' -f $used, ($tool.Process.WorkingSet64 / 1MB))
            # What the memory is made of: what only the app has, and the largest of the files that it has loaded.
            $large = $tool.Process.Modules | Sort-Object ModuleMemorySize -Descending | Select-Object -First 8 | ForEach-Object { '{0} {1:n0} MB' -f $_.ModuleName, ($_.ModuleMemorySize / 1MB) }
            Add-Result 'note' 'memory of the idle app' ('{0:n0} MB in use, {1:n0} MB of its own, {2} threads; largest files: {3}' -f ($tool.Process.WorkingSet64 / 1MB), ($tool.Process.PrivateMemorySize64 / 1MB), $tool.Process.Threads.Count, ($large -join ', '))
            [void]$tool.Process.CloseMainWindow()
        } finally {
            $run = Wait-Tool $tool 30 'run the app'
            Add-Check ($run.Code -eq 0) 'the app ends when its window is closed' "$($run.Text.Trim()) (code $($run.Code))" $run.Log
            Start-Sleep -Seconds 1
            Add-Check (-not (Test-Path -Path (Join-Path $data 'crash*'))) 'and leaves no crash file' (@(Get-ChildItem -LiteralPath $data -Name -ErrorAction SilentlyContinue) -join ', ')
            Remove-Item -LiteralPath $data -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
    Ask 'the memory of a crash' { Test-Dumps $exe $data }
    Ask 'a download to another drive' {
        $there = Join-Path (Get-OtherDrive) 'bdownloader-trial'
        try { Test-Download $exe $exe $there $data 'the app' } finally { Remove-Item -LiteralPath $there, $data -Recurse -Force -ErrorAction SilentlyContinue }
    }
}

# Whether Windows writes the memory of a program to a file when it crashes. It is told to, for these programs only. The
# program `dump` crashes without our function first: if that leaves no file, the other answers would mean nothing.
function Test-Dumps([string]$Exe, [string]$Data) {
    $dump = Join-Path $Work 'dump.exe'
    $run = Invoke-Tool 'clang' @('-O2', '-o', $dump, (Join-Path $PSScriptRoot 'dump/dump.c')) 60 'build dump'
    if ($run.Code -ne 0) { Add-Run 'the program that crashes builds' $run; return }
    $to = (New-Item -ItemType Directory -Force -Path (Join-Path $Work 'dumps')).FullName
    $names = (Split-Path -Leaf $dump), (Split-Path -Leaf $Exe)
    $keys = $names | ForEach-Object { "HKLM:\SOFTWARE\Microsoft\Windows\Windows Error Reporting\LocalDumps\$_" }
    $reports = Join-Path $env:ProgramData 'Microsoft\Windows\WER'
    # The files and reports about a program since the last look, within some seconds: Windows writes them after its end.
    $look = {
        param([string]$Name, [int]$Seconds)
        for ($i = 0; $i -lt $Seconds; $i++) {
            Start-Sleep -Seconds 1
            $found = @(Get-ChildItem -LiteralPath $to -Filter "$Name*" -ErrorAction SilentlyContinue)
            if ($found) { Start-Sleep -Seconds 3; break }
        }
        $found = @(Get-ChildItem -LiteralPath $to -Filter "$Name*" -ErrorAction SilentlyContinue | ForEach-Object { '{0} {1:n1} MB' -f $_.Name, ($_.Length / 1MB) })
        $found += @(Get-ChildItem -Path "$reports\ReportQueue", "$reports\ReportArchive" -Filter "*_$Name*" -ErrorAction SilentlyContinue | ForEach-Object Name)
        Remove-Item -Path "$to\*", "$reports\ReportQueue\*_$Name*", "$reports\ReportArchive\*_$Name*" -Recurse -Force -ErrorAction SilentlyContinue
        $found
    }
    try {
        foreach ($key in $keys) {
            [void](New-Item -Path $key -Force)
            [void](New-ItemProperty -LiteralPath $key -Name DumpFolder -PropertyType ExpandString -Value $to)
            # 2: all of its memory.
            [void](New-ItemProperty -LiteralPath $key -Name DumpType -PropertyType DWord -Value 2)
        }
        $works = @{}
        foreach ($kind in 'access', 'abort', 'failfast') {
            $run = Invoke-Tool $dump @('plain', $kind) 60 "dump plain $kind"
            $found = @(& $look 'dump.exe' 15)
            $works[$kind] = [bool]$found
            Add-Result $(if ($found) { 'yes' } elseif ($kind -eq 'failfast') { 'note' } else { 'unknown' }) "Windows writes the memory of a program that does nothing about it ($kind)" "code $($run.Code); $($found -join ', ')" $run.Log
            $run = Invoke-Tool $dump @('ours', $kind) 60 "dump ours $kind"
            $found = @(& $look 'dump.exe' 15)
            $detail = "code $($run.Code); $($run.Text.Trim()); $(if ($found) { $found -join ', ' } else { 'no file' })"
            # Nothing that a program does can stop the last kind for sure, so it is only looked at.
            if ($kind -eq 'failfast') { Add-Result 'note' "the same after our function ($kind)" $detail $run.Log }
            elseif ($works[$kind]) { Add-Check (-not $found) "but not after our function ($kind)" $detail $run.Log }
            else { Add-Result 'unknown' "but not after our function ($kind)" "Windows writes none at all here; $detail" $run.Log }
        }
        foreach ($kind in 'access', 'abort') {
            $tool = Start-Tool $Exe
            Start-Sleep -Seconds 5
            $run = Invoke-Tool $dump @('remote', $kind, "$($tool.Process.Id)") 60 "dump remote $kind"
            $ended = $run.Code -eq 0
            $app = Wait-Tool $tool 10 "the app crashes, $kind"
            if (-not $ended) { Add-Result 'unknown' "the app crashes ($kind)" $run.Text.Trim() $run.Log; continue }
            $found = @(& $look (Split-Path -Leaf $Exe) 15)
            $detail = "code $($app.Code); $(if ($found) { $found -join ', ' } else { 'no file' })"
            if ($works[$kind]) { Add-Check (-not $found) "a crash of the app leaves none of its memory ($kind)" $detail $app.Log }
            else { Add-Result 'unknown' "a crash of the app leaves none of its memory ($kind)" "Windows writes none at all here; $detail" $app.Log }
            $file = Join-Path $Data 'crash-new.txt'
            $words = if (Test-Path -LiteralPath $file) { (Get-Content -Raw -LiteralPath $file).Trim() } else { 'no crash file' }
            if ($kind -eq 'access') { Add-Check (Test-Path -LiteralPath $file) 'and the crash watch still hears of it' $words $app.Log }
            else { Add-Result 'note' 'what the crash watch says after abort()' $words $app.Log }
            Remove-Item -LiteralPath $Data -Recurse -Force -ErrorAction SilentlyContinue
        }
    } finally {
        foreach ($key in $keys) { Remove-Item -LiteralPath $key -Recurse -Force -ErrorAction SilentlyContinue }
        Remove-Item -LiteralPath $to, $Data -Recurse -Force -ErrorAction SilentlyContinue
    }
}

# Downloads a file and an archive with the app, by commands, and compares them. Ends the app, and leaves all files.
function Test-Download([string]$Exe, [string]$Command, [string]$There, [string]$Data, [string]$Name) {
    $site = New-Item -ItemType Directory -Force -Path (Join-Path $Work 'site')
    $bytes = [byte[]]::new(3000000); [System.Random]::new(1).NextBytes($bytes)
    [System.IO.File]::WriteAllBytes((Join-Path $site 'data.bin'), $bytes)
    Set-Content -LiteralPath (Join-Path $site 'inside.txt') -Value 'what was inside'
    Compress-Archive -LiteralPath (Join-Path $site 'inside.txt') -DestinationPath (Join-Path $site 'pack.zip') -Force
    # The folder as if the user had chosen it, and links that start by themselves.
    New-Item -ItemType Directory -Force -Path $Data | Out-Null
    $settings = @{ version = 1; app = '0.1.0'; data = @{ download_folder = "$There\films"; start_automatically = $true } } | ConvertTo-Json
    Set-Content -LiteralPath (Join-Path $Data 'settings.json') -Value $settings -Encoding utf8NoBOM
    $server = Start-FileServer $site.FullName 8099
    $tool = Start-Tool $Exe
    try {
        Start-Sleep -Seconds 4
        foreach ($file in 'data.bin', 'pack.zip') {
            $run = Invoke-Tool $Command @('add', "http://127.0.0.1:8099/$file") 30 "$Name add $file"
            if ($run.Code -ne 0) { Add-Result 'unknown' "the link of $file" "$($run.Text.Trim()) (code $($run.Code))" $run.Log }
        }
        $found = @{}
        for ($i = 0; $i -lt 60 -and $found.Count -lt 3; $i++) {
            Start-Sleep -Seconds 1
            foreach ($file in 'data.bin', 'pack.zip', 'inside.txt') {
                $path = Get-ChildItem -LiteralPath $There -Recurse -File -Filter $file -ErrorAction SilentlyContinue | Select-Object -First 1
                if ($path) { $found[$file] = $path.FullName }
            }
        }
        $list = (Invoke-Tool $Command @('list') 30 "$Name list").Text.Trim()
        $same = $found['data.bin'] -and (Get-FileHash -LiteralPath $found['data.bin']).Hash -eq (Get-FileHash -LiteralPath (Join-Path $site 'data.bin')).Hash
        Add-Check ([bool]$same) "$Name downloads a file to $There, unchanged" "$($found['data.bin']); $list"
        Add-Check ([bool]$found['inside.txt']) "$Name unpacks an archive there" "$($found['inside.txt'])"
        foreach ($file in 'data.bin', 'inside.txt') {
            if ($found[$file]) { Add-Check ((Get-Mark $found[$file]) -ceq $FromInternet) "$Name marks $file as a file from the internet, without its link" "$(Get-Mark $found[$file])" }
        }
        $tool.Process.Refresh()
        [void]$tool.Process.CloseMainWindow()
    } finally {
        $run = Wait-Tool $tool 30 "$Name while it downloads"
        Add-Check ($run.Code -eq 0) "$Name ends after its downloads" "$($run.Text.Trim()) (code $($run.Code))" $run.Log
        Stop-Job $server; Remove-Job $server -Force
    }
}

# The installer with this program, marked as a test. Nothing if it cannot be made.
function New-TestInstaller([string]$Program, [string]$Licenses) {
    $dist = Join-Path $Work 'dist'
    Remove-Item -LiteralPath $dist -Recurse -Force -ErrorAction SilentlyContinue
    $env:BD_TEST = '1'
    if ($Licenses) { $env:BD_LICENSES = $Licenses.Replace('\', '/') }
    try { $run = Invoke-Tool (Get-Bash) @('packaging/windows.sh', $Program.Replace('\', '/'), '0.1.0', $dist.Replace('\', '/')) 300 'make the installer' $Root }
    finally { $env:BD_TEST = $null; $env:BD_LICENSES = $null }
    Add-Run 'the installer is made' $run
    $made = Get-ChildItem -Path $dist -Filter '*.msi' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($made) { Add-Result 'note' 'size of the installer' ('{0:n2} MB' -f ($made.Length / 1MB)) }
    $made
}

# Git's, and not the one of Windows, which wants a Linux.
function Get-Bash { Join-Path (Split-Path -Parent (Split-Path -Parent (Get-Command git).Source)) 'bin/bash.exe' }

# The installer, made of the app that the part 'app' built, as a user has it. It is marked as a test.
function Invoke-MsiPart {
    $folder = Join-Path $Work 'app'
    $program = Join-Path $folder 'bdownloader.exe'
    if (-not (Test-Path -LiteralPath $program)) { Add-Result 'unknown' 'the installer' "the part 'app' has built no program"; return }
    $data = Join-Path $env:LOCALAPPDATA 'bdownloader'
    $there = Join-Path $env:LOCALAPPDATA 'Programs\bDownloader'
    if ((Test-Path -LiteralPath $data) -or (Test-Path -LiteralPath $there)) { Add-Result 'unknown' 'the installer' 'bDownloader is installed or was used here, and this test would delete it'; return }
    $files = Join-Path $Work 'msi-files'
    $script:msi = $null
    Ask 'the installer is made' { $script:msi = New-TestInstaller $program }
    if (-not $script:msi) { return }
    $msiexec = Join-Path $env:SystemRoot 'System32\msiexec.exe'
    $exe = Join-Path $there 'bdownloader.exe'; $com = Join-Path $there 'bdownloader.com'
    $link = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\bDownloader (experimental).lnk'
    $userPath = { [string][Environment]::GetEnvironmentVariable('Path', 'User') }
    try {
        Ask 'installing' {
            $log = Join-Path $Work 'install.log'
            $run = Invoke-Tool $msiexec @('/i', $script:msi.FullName, '/qn', '/norestart', '/l*v', $log) 120 'install'
            Add-Check ($run.Code -eq 0 -and (Test-Path -LiteralPath $exe)) 'it installs without a question' "code $($run.Code)" $log
            Add-Check (Test-Path -LiteralPath $link) 'the app is in the start menu' $link
            Add-Check ((& $userPath) -like "*$there*") 'its folder is in the PATH of the user' (& $userPath)
        }
        if (-not (Test-Path -LiteralPath $exe)) { return }
        Ask 'the installed command' {
            # As a new terminal looks for it: `bdownloader` alone.
            $before = $env:Path; $env:Path = "$before;$(& $userPath)"
            try { $run = Invoke-Tool (Join-Path $env:SystemRoot 'System32\cmd.exe') @('/d', '/c', 'where bdownloader & bdownloader status') 30 'command by name' } finally { $env:Path = $before }
            $first = ($run.Text -split "`r?`n")[0]
            Add-Check ($first -eq $com -and $run.Text -match 'not running') '`bdownloader` in a terminal is the program for terminals, and it prints there' $run.Text.Trim() $run.Log
            # It starts the app, which stays when the command has ended.
            $run = Invoke-Tool $com @('add', 'https://example.com/a.bin') 60 'add without the app'
            $app = @(Get-Process -Name 'bdownloader' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })
            Add-Check ($run.Code -eq 0 -and $app) 'a command starts the app, and ends without it' "$($run.Text.Trim()) (code $($run.Code)), $($app.Count) processes" $run.Log
            for ($i = 0; $i -lt 20; $i++) {
                $window = $app | ForEach-Object { $_.Refresh(); $_ } | Where-Object { -not $_.HasExited -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
                if ($window) { break }
                Start-Sleep -Milliseconds 500
            }
            Add-Check ([bool]$window) 'and the app has its window' ''
            if ($window) { [void]$window.CloseMainWindow() }
            for ($i = 0; $i -lt 40 -and (Get-Process -Name 'bdownloader' -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 250 }
            $left = @(Get-Process -Name 'bdownloader' -ErrorAction SilentlyContinue)
            Add-Check ($left.Count -eq 0) 'no process is left after its window is closed' "$($left.Count)"
            $left | Stop-Process -Force
            Remove-Item -LiteralPath $data -Recurse -Force -ErrorAction SilentlyContinue
        }
        Ask 'the installed app downloads' { Test-Download $exe $com $files $data 'the installed app' }
    } finally {
        Ask 'removing' {
            $log = Join-Path $Work 'remove.log'
            $run = Invoke-Tool $msiexec @('/x', $script:msi.FullName, '/qn', '/norestart', '/l*v', $log) 120 'remove'
            Add-Check ($run.Code -eq 0 -and -not (Test-Path -LiteralPath $there)) 'removing it leaves nothing of the program' "code $($run.Code), $(@(Get-ChildItem -LiteralPath $there -Recurse -Name -ErrorAction SilentlyContinue) -join ', ')" $log
            Add-Check (-not (Test-Path -LiteralPath $link) -and (& $userPath) -notlike "*$there*") 'nor in the start menu and the PATH' (& $userPath)
            Add-Check ((Test-Path -LiteralPath (Join-Path $data 'settings.json')) -and (Get-ChildItem -LiteralPath $files -Recurse -File -Filter 'data.bin' -ErrorAction SilentlyContinue)) 'the user''s settings and downloads stay' ''
            Remove-Item -LiteralPath $data, $files -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

# A web server with the files of one folder, on this computer only.
function Start-FileServer([string]$Folder, [int]$Port) {
    Start-ThreadJob -ArgumentList $Folder, $Port -ScriptBlock {
        param($folder, $port)
        $listener = [System.Net.HttpListener]::new()
        $listener.Prefixes.Add("http://127.0.0.1:$port/")
        $listener.Start()
        try {
            while ($true) {
                # Not one endless wait, so that the job can be stopped.
                $next = $listener.GetContextAsync()
                while (-not $next.Wait(200)) { }
                $context = $next.Result
                $file = Join-Path $folder ([System.IO.Path]::GetFileName($context.Request.Url.AbsolutePath))
                try {
                    if (Test-Path -LiteralPath $file -PathType Leaf) {
                        $bytes = [System.IO.File]::ReadAllBytes($file)
                        $context.Response.ContentLength64 = $bytes.Length
                        if ($context.Request.HttpMethod -ne 'HEAD') { $context.Response.OutputStream.Write($bytes, 0, $bytes.Length) }
                    } else { $context.Response.StatusCode = 404 }
                } catch { Write-Host "the web server: $($_.Exception.Message)" } finally { try { $context.Response.Close() } catch { } }
            }
        } finally { $listener.Close() }
    }
}

# Gives a copy of pkg/wasm the source of the engine. Says whether that worked.
function Add-Engine([string]$Package) {
    $env:BD_WAMR_CACHE = (Join-Path $Work 'wamr') -replace '\\', '/'
    $run = Invoke-Tool (Get-Bash) @(((Join-Path $Root 'packaging/wamr/add') -replace '\\', '/'), ($Package -replace '\\', '/')) 180 'engine'
    Add-Run 'fetch the engine' $run
    $run.Code -eq 0
}

# The engine for the probe: the C files that pkg/wasm compiles on Linux, with WAMR's own for Windows in the place of those for Linux.
function Get-EngineOptions([string]$Package) {
    $text = Get-Content -Raw -LiteralPath (Join-Path $Package 'package.blood')
    $part = { param($from, $to) $text.Substring($text.IndexOf($from), $text.IndexOf($to) - $text.IndexOf($from)) }
    $words = { param($in, $pattern) [regex]::Matches($in, $pattern) | ForEach-Object { $_.Groups[1].Value } }
    $linux = & $part 'linux: Link' 'macos: Link'
    $own = 'platform_init', 'win_malloc', 'win_memmap', 'win_thread', 'win_time' | ForEach-Object { "wamr/core/shared/platform/windows/$_.c" }
    $sources = @('shim.c') + @(& $words $linux '"(wamr/[^"]+\.c)"' | Where-Object { $_ -notmatch '/platform/' }) + $own + 'wamr/core/shared/platform/common/memory/mremap.c'
    $folders = @(& $words $linux '"(wamr/[^".]+)"' | ForEach-Object { $_ -replace 'platform/linux$', 'platform/windows' })
    @(& $words (& $part 'common: Link' 'linux: Link') '"(-[^"]+)"') + '-DBH_PLATFORM_WINDOWS' + '-DHAVE_STRUCT_TIMESPEC' +
        @($folders | ForEach-Object { '-I'; Join-Path $Package $_ }) + @($sources | ForEach-Object { Join-Path $Package $_ })
}

# The DLLs that Windows loads when the program starts: those it names, and those that they name. A name `api-ms-…` stands for one that only Windows
# knows, so the probe also asks the running program. Not those that a DLL loads only when it needs them.
function Get-StartLibraries([string]$File) {
    $dumpbin = Get-ChildItem -Path "$env:ProgramFiles\Microsoft Visual Studio\*\*\VC\Tools\MSVC\*\bin\Hostx64\x64\dumpbin.exe" | Select-Object -Last 1
    $known = [System.Collections.Generic.SortedSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $next = [System.Collections.Generic.Queue[string]]::new()
    $next.Enqueue($File)
    while ($next.Count) {
        $run = Invoke-Tool $dumpbin.FullName @('/nologo', '/dependents', $next.Dequeue()) 60 'libraries at the start'
        if ($run.Code -ne 0) { throw 'dumpbin failed' }
        foreach ($name in @(Get-Dependents $run.Text)) {
            $path = Join-Path $env:SystemRoot "System32/$name"
            if ($name -notmatch '^(api|ext)-ms-' -and $known.Add($name) -and (Test-Path -LiteralPath $path)) { $next.Enqueue($path) }
        }
    }
    $known
}

# The names in what dumpbin prints, without those of the part about "delay load".
function Get-Dependents([string]$Text) {
    [regex]::Matches(($Text -split 'delay load dependencies')[0], '(?m)^\s+(\S+\.dll)\s*$') | ForEach-Object { $_.Groups[1].Value }
}

# A small drive in a file, with a file system that has no permissions. $null if it cannot be made.
function New-BareDrive([string]$File) {
    $used = @([System.IO.DriveInfo]::GetDrives() | ForEach-Object { $_.Name.Substring(0, 1) })
    $letter = 'T', 'U', 'V', 'W' | Where-Object { $_ -notin $used } | Select-Object -First 1
    $script = Join-Path $Work 'drive.txt'
    Set-Content -LiteralPath $script -Value "create vdisk file=`"$File`" maximum=64 type=expandable`nselect vdisk file=`"$File`"`nattach vdisk`ncreate partition primary`nformat fs=exfat quick`nassign letter=$letter"
    $run = Invoke-Tool 'diskpart.exe' @('/s', $script) 90 'make a drive'
    $made = Get-Volume -DriveLetter $letter -ErrorAction SilentlyContinue
    Add-Result $(if ($made -and $made.FileSystem -eq 'exFAT') { 'note' } else { 'unknown' }) 'a drive without permissions' "code $($run.Code), $(if ($made) { $made.FileSystem })" $run.Log
    if ($made) { "${letter}:" }
}

function Remove-BareDrive([string]$File) {
    if (-not (Test-Path -LiteralPath $File)) { return }
    $script = Join-Path $Work 'drive.txt'
    Set-Content -LiteralPath $script -Value "select vdisk file=`"$File`"`ndetach vdisk"
    [void](Invoke-Tool 'diskpart.exe' @('/s', $script) 60 'remove the drive')
    Remove-Item -LiteralPath $File -Force -ErrorAction SilentlyContinue
}

# Can code that took over a worker for plugin files get out of a container? docs/findings/windows-plugins.md.
function Invoke-ContainerPart {
    $source = Join-Path $PSScriptRoot 'container'
    # Where both users can read it. The probe makes its own copies in the folder of each.
    $public = Join-Path $env:PUBLIC 'bdownloader-container'
    Remove-Item -LiteralPath $public -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force -Path $public | Out-Null
    $common = '-O1', '-fuse-ld=lld', '-fms-runtime-lib=static', '-DUNICODE', '-D_UNICODE', '-D_CRT_SECURE_NO_WARNINGS'
    $build = {
        param([string]$Name, [string[]]$Files, [string[]]$Libraries)
        $run = Invoke-Tool 'clang' ($common + $Files + @($Libraries | ForEach-Object { "-l$_" }) + @('-o', (Join-Path $public "$Name.exe"))) 300 "build $Name"
        Add-Run "build '$Name'" $run
        $run.Code -eq 0
    }
    # Without the window system a program cannot load these, so it would not start.
    $check = {
        param([string]$Name)
        $all = @(Get-StartLibraries (Join-Path $public "$Name.exe"))
        $wrong = @($all | Where-Object { $_ -in 'user32.dll', 'gdi32.dll', 'ole32.dll', 'shell32.dll', 'comctl32.dll' })
        $good = $all.Count -gt 0 -and $wrong.Count -eq 0
        Add-Check $good "'$Name' needs nothing of the window system to start" ($all -join ', ')
        $good
    }
    $ok = & $build 'probe' @('start.c', 'attempts.c', 'probe.c', 'app.c' | ForEach-Object { Join-Path $source $_ }) @('ws2_32', 'userenv', 'advapi32', 'crypt32', 'user32', 'gdi32', 'ole32', 'shell32')
    $ok = (& $build 'inside' @('attempts.c', 'confined.c', 'inside.c' | ForEach-Object { Join-Path $source $_ }) @('ws2_32', 'advapi32')) -and $ok
    $ok = (& $build 'libraries' @(Join-Path $source 'libraries.c') @('user32', 'gdi32', 'ole32', 'd3d12', 'dxgi', 'dwrite')) -and $ok
    $wasm = Join-Path $Work 'wasm'
    Remove-Item -LiteralPath $wasm -Recurse -Force -ErrorAction SilentlyContinue
    Copy-Item -LiteralPath (Join-Path $Root 'pkg/wasm') -Destination $wasm -Recurse
    if (-not (Add-Engine $wasm)) { return }
    $ok = (& $build 'worker' ((Get-EngineOptions $wasm) + @('confined.c', 'worker.c' | ForEach-Object { Join-Path $source $_ })) @('advapi32')) -and $ok
    if (-not $ok) { return }
    $ok = & $check 'inside'
    $ok = (& $check 'worker') -and $ok
    if (-not $ok) { return }
    $files = (New-Item -ItemType Directory -Path (Join-Path $public 'files')).FullName
    Copy-Item -Path (Join-Path $Root 'docker/pluginfiles/hostile/*.wasm') -Destination $files
    $run = Invoke-Tool 'node' @((Join-Path $Root 'docker/pluginfiles/attacks.mjs'), $files) 60 'attacks'
    if ($run.Code -ne 0) { Add-Run 'write the other hostile files' $run; return }

    $disk = Join-Path $Work 'bare.vhd'
    $there = Join-Path (Get-OtherDrive) 'bdownloader-container'
    New-Item -ItemType Directory -Force -Path $there | Out-Null
    $second = $null
    try { $second = New-SecondUser } catch { Add-Result 'unknown' 'a second user for the probe' $_.Exception.Message }
    try {
        $bare = New-BareDrive $disk
        $run = Invoke-Tool (Join-Path $public 'probe.exe') (@('all', 'administrator') + @((Join-Path $public 'administrator.txt'), (Join-Path $public 'inside.exe'), (Join-Path $public 'worker.exe'), (Join-Path $public 'libraries.exe'), $files, $there) + @($bare | Where-Object { $_ })) 480 'probe as administrator'
        $run.Text += Get-Content -Raw -LiteralPath (Join-Path $public 'administrator.txt') -ErrorAction SilentlyContinue
        Add-Reported 'the probe as the administrator' $run
        Copy-Item -LiteralPath (Join-Path $public 'administrator.txt') -Destination $Logs -ErrorAction SilentlyContinue

        Ask 'the probe as an ordinary user' {
            if (-not $second) { return }
            foreach ($folder in $public, $there) { [void](Invoke-Tool 'icacls.exe' @($folder, '/grant', "$($second.UserName):(OI)(CI)M") 30 'rights') }
            $started = Get-Date
            $arguments = @('all', 'user') + @((Join-Path $public 'user.txt'), (Join-Path $public 'inside.exe'), (Join-Path $public 'worker.exe'), (Join-Path $public 'libraries.exe'), $files, $there | ForEach-Object { "`"$_`"" }) + @($bare | Where-Object { $_ })
            $process = Start-Process -FilePath (Join-Path $public 'probe.exe') -ArgumentList $arguments -Credential $second -LoadUserProfile -WorkingDirectory $public -WindowStyle Hidden -PassThru
            [void]$process.Handle
            $late = -not $process.WaitForExit(480000)
            if ($late) { $process.Kill($true); [void]$process.WaitForExit(10000) }
            $text = "$(Get-Content -Raw -LiteralPath (Join-Path $public 'user.txt') -ErrorAction SilentlyContinue)"
            Set-Content -LiteralPath (Join-Path $Logs 'user.txt') -Value $text -Encoding utf8NoBOM
            Add-Reported 'the probe as an ordinary user' ([pscustomobject]@{ Text = $text; Late = $late; Code = $process.ExitCode; Log = 'user.txt'; Seconds = [int]((Get-Date) - $started).TotalSeconds })
        }
    } finally {
        Remove-BareDrive $disk
        if ($second) { try { Remove-LocalUser -Name 'bd-trial' } catch { Write-Host "could not remove the second user: $($_.Exception.Message)" } }
        Remove-Item -LiteralPath $public, $there -Recurse -Force -ErrorAction SilentlyContinue
    }
}

# What Windows keeps of the containers for plugin files: one folder for each. Call it as @(Get-KeptContainers): PowerShell makes nothing of an empty list
# that a function gives.
function Get-KeptContainers { @(Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA 'Packages') -Filter 'bdownloader.plugin.*' -Name -ErrorAction SilentlyContinue) }

# The app and its program for plugin files, built as for a release and installed as a user has it: does it run the good files and hold the
# hostile ones, and is nothing left of it? docs/findings/windows-plugins.md.
function Invoke-PluginsPart {
    $data = Join-Path $env:LOCALAPPDATA 'bdownloader'
    $there = Join-Path $env:LOCALAPPDATA 'Programs\bDownloader'
    if ((Test-Path -LiteralPath $data) -or (Test-Path -LiteralPath $there)) { Add-Result 'unknown' 'plugin files in the app' 'bDownloader is installed or was used here, and this test would delete it'; return }
    $app = Join-Path $there 'bdownloader.exe'; $com = Join-Path $there 'bdownloader.com'; $worker = Join-Path $there 'bdownloader-plugins.exe'
    $checks = Join-Path $Work 'checks'
    $files = Join-Path $Work 'plugin-files'
    $tutorial = Join-Path $Work 'fakehost.wasm'
    $script:msi = $null
    Ask 'the release' {
        # The same script as for a release, which gives the engine to the program for plugin files alone.
        $folder = Join-Path $Work 'release'
        $program = Join-Path $folder 'bdownloader.exe'
        $run = Invoke-Tool (Get-Bash) @(((Join-Path $Root 'packaging/app/build') -replace '\\', '/'), ($folder -replace '\\', '/')) 1100 'build the release'
        Add-Run 'the app builds as for a release' $run
        if ($run.Code -ne 0) { return }
        $run = Invoke-Tool 'node' @((Join-Path $Root 'packaging/windows/engine.mjs'), $program, (Join-Path $folder 'bdownloader-plugins.exe')) 30 'where the engine is'
        Add-Check ($run.Code -eq 0) 'the engine is in the program for plugin files, and not in the app' $run.Text.Trim() $run.Log
        $all = @(Get-StartLibraries (Join-Path $folder 'bdownloader-plugins.exe'))
        Add-Check ($all.Count -gt 0 -and -not ($all | Where-Object { $_ -in 'user32.dll', 'gdi32.dll', 'ole32.dll', 'shell32.dll', 'comctl32.dll' })) 'the program for plugin files needs nothing of the window system to start' ($all -join ', ')
        $script:msi = New-TestInstaller $program (Join-Path $folder 'licenses')
    }
    if (-not $script:msi) { return }
    $script:checker = $null
    Ask 'the program with the checks, and the plugin of the tutorial' {
        Remove-Item -LiteralPath $checks, $files -Recurse -Force -ErrorAction SilentlyContinue
        New-Item -ItemType Directory -Force -Path $checks, $files | Out-Null
        $run = Invoke-Tool (Get-Bash) @(((Join-Path $Root 'docker/pluginfiles/workspace') -replace '\\', '/'), ($checks -replace '\\', '/')) 120 'workspace of the checks'
        if ($run.Code -ne 0) { Add-Run 'the workspace of the checks' $run; return }
        Copy-Item -LiteralPath (Join-Path $Root 'examples/fakehost') -Destination (Join-Path $checks 'tutorial') -Recurse
        $list = Join-Path $checks 'workspace.blood'
        Set-Content -LiteralPath $list -Value ((Get-Content -Raw -LiteralPath $list) -replace '"sample"\]', '"sample", "tutorial"]') -Encoding utf8NoBOM
        $run = Invoke-Tool 'blood' @('pkg', 'lock') 180 'lock the checks' $checks
        if ($run.Code -ne 0) { Add-Run 'lock the packages of the checks' $run; return }
        # The command of docs/plugins/tutorial.md.
        $before = $env:BLOOD_CPU; $env:BLOOD_CPU = '-mno-simd128'
        try { $run = Invoke-Tool 'blood' @('build', 'fakehost', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '--opt', 's', '-o', $tutorial) 300 'build the plugin of the tutorial' $checks }
        finally { $env:BLOOD_CPU = $before }
        Add-Run 'the plugin of the tutorial is built on Windows, with its own command' $run
        $exe = Join-Path $checks 'files_check.exe'
        $run = Invoke-Tool 'blood' @('build', '--release', 'files_check.main', '-o', $exe) 420 'build the checks' $checks
        Add-Run 'the program with the checks is built' $run
        if ($run.Code -ne 0) { return }
        Copy-Item -Path (Join-Path $Root 'docker/pluginfiles/hostile/*.wasm') -Destination $files
        $sample = [System.IO.File]::ReadAllBytes((Join-Path $Root 'docker/pluginfiles/kept/sdk-1.0.wasm'))
        [System.IO.File]::WriteAllBytes((Join-Path $files 'sample.wasm'), $sample)
        [System.IO.File]::WriteAllBytes((Join-Path $files 'cut.wasm'), $sample[0..49999])
        [System.IO.File]::WriteAllText((Join-Path $files 'text.wasm'), "hello`n")
        [System.IO.File]::WriteAllBytes((Join-Path $files 'empty.wasm'), [byte[]]::new(0))
        $run = Invoke-Tool 'node' @((Join-Path $Root 'docker/pluginfiles/attacks.mjs'), $files) 60 'write the attacks'
        if ($run.Code -ne 0) { Add-Run 'write the other hostile files' $run; return }
        $script:checker = $exe
    }
    $msiexec = Join-Path $env:SystemRoot 'System32\msiexec.exe'
    try {
        Ask 'installing' {
            $log = Join-Path $Work 'install.log'
            $run = Invoke-Tool $msiexec @('/i', $script:msi.FullName, '/qn', '/norestart', '/l*v', $log) 120 'install'
            Add-Check ($run.Code -eq 0 -and (Test-Path -LiteralPath $app) -and (Test-Path -LiteralPath $worker)) 'the app and its program for plugin files are installed' "code $($run.Code)" $log
        }
        if (-not (Test-Path -LiteralPath $worker)) { return }
        Ask 'the installed app looks at plugin files' {
            foreach ($good in @((Join-Path $files 'sample.wasm'), $tutorial | Where-Object { Test-Path -LiteralPath $_ })) {
                $run = Invoke-Tool $com @('plugin', 'check', $good) 60 "check $(Split-Path -Leaf $good)"
                Add-Check ($run.Code -eq 0) "the command plugin check takes $(Split-Path -Leaf $good)" "$($run.Text.Trim()) (code $($run.Code))" $run.Log
            }
            foreach ($bad in 'loop_at_start', 'huge_memory', 'imports', 'text') {
                $run = Invoke-Tool $com @('plugin', 'check', (Join-Path $files "$bad.wasm")) 60 "check $bad"
                Add-Check ($run.Code -eq 1 -and $run.Text.Trim() -and $run.Text -notmatch 'does not run plugin files|started with rights') "and refuses the hostile file $bad" "$($run.Text.Trim()) (code $($run.Code))" $run.Log
            }
            $kept = @(Get-KeptContainers)
            Add-Check ($kept.Count -eq 0) 'nothing is left of their containers' ($kept -join ', ')
        }
        if ($script:checker) {
            Ask 'every plugin file in the installed worker' {
                $run = Invoke-Tool $script:checker @($worker, $files) 420 'all plugin files' $checks
                $lines = @($run.Text -split "`r?`n")
                $wrong = @($lines | Where-Object { $_ -match '^FAIL' })
                Add-Check ($run.Code -eq 0 -and $lines -contains '0 failed') 'good plugin files work, hostile ones are held, and others go on meanwhile' "$(@($lines | Where-Object { $_ -match '^ok' }).Count) right; $($wrong -join '; ') (code $($run.Code))" $run.Log
            }
            if (Test-Path -LiteralPath $tutorial) { Ask 'the plugin of the tutorial in the app' { Test-TutorialPlugin $app $com $worker $tutorial $data } }
            Ask 'a killed program' {
                $tool = Start-Tool $script:checker @($worker, $files) $checks
                $running = { @(Get-Process -Name 'bdownloader-plugins' -ErrorAction SilentlyContinue) }
                for ($i = 0; $i -lt 200 -and -not (& $running); $i++) { Start-Sleep -Milliseconds 50 }
                $seen = @(& $running).Count
                $tool.Process.Kill($false)
                [void](Wait-Tool $tool 10 'killed on purpose')
                for ($i = 0; $i -lt 30 -and (& $running); $i++) { Start-Sleep -Milliseconds 100 }
                $left = @(& $running).Count
                Add-Check ($seen -gt 0 -and $left -eq 0) 'its programs for plugin files end with it' "$seen before, $left after"
                # So that the removal below has something to take back.
                $script:kept = @(Get-KeptContainers)
                Add-Result $(if ($script:kept.Count) { 'note' } else { 'unknown' }) 'what Windows keeps then' ($script:kept -join ', ')
            }
        }
    } finally {
        Ask 'removing' {
            $log = Join-Path $Work 'remove.log'
            $run = Invoke-Tool $msiexec @('/x', $script:msi.FullName, '/qn', '/norestart', '/l*v', $log) 120 'remove'
            $kept = @(Get-KeptContainers)
            Add-Check ($run.Code -eq 0 -and -not (Test-Path -LiteralPath $there)) 'removing the app leaves nothing of it' "code $($run.Code)" $log
            Add-Check ($kept.Count -eq 0) 'nor of the containers' ($kept -join ', ') $log
            Remove-Item -LiteralPath $data -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

# A link of the fake host in the installed app, as docker/tutorial/run does it: with the plugin of the tutorial, and the site at its real address. The
# site is on this computer, at an address that is not private, because a plugin may not go to one. The plugin asks for the page, waits, and
# asks for the captcha. Nobody answers it here; the checks above go on to the file with the sample plugin.
function Test-TutorialPlugin([string]$Exe, [string]$Command, [string]$Worker, [string]$Plugin, [string]$Data) {
    $site = New-Item -ItemType Directory -Force -Path (Join-Path $Work 'tutorial-site')
    $address = '44.128.7.1'
    $names = Join-Path $env:SystemRoot 'System32\drivers\etc\hosts'
    $namesBefore = [System.IO.File]::ReadAllText($names)
    $host1 = $null; $host2 = $null; $tool = $null; $trusted = $null
    try {
        $run = Invoke-Tool (Get-Bash) @(((Join-Path $Root 'packaging/app/build-fakehost') -replace '\\', '/'), ($site.FullName -replace '\\', '/')) 420 'build the fake host'
        if ($run.Code -ne 0) { Add-Run 'the fake host is built' $run; return }
        Copy-Item -LiteralPath (Join-Path $Root 'docker/tutorial/host.mjs'), (Join-Path $Root 'tools/sdk-git.mjs') -Destination $site
        # Git's Bash would make a path of a name such as /CN=.
        $env:MSYS_NO_PATHCONV = '1'
        try { $run = Invoke-Tool (Get-Bash) @(((Join-Path $Root 'docker/tutorial/certs') -replace '\\', '/'), ($site.FullName -replace '\\', '/')) 60 'certificate' } finally { $env:MSYS_NO_PATHCONV = $null }
        if ($run.Code -ne 0) { Add-Run 'a certificate for the fake host' $run; return }
        $trusted = Import-Certificate -FilePath (Join-Path $site 'ca.pem') -CertStoreLocation Cert:\LocalMachine\Root
        New-NetIPAddress -InterfaceIndex 1 -IPAddress $address -PrefixLength 32 -SkipAsSource $true -PolicyStore ActiveStore | Out-Null
        [System.IO.File]::AppendAllText($names, "`r`n$address fakehost.test`r`n")
        $host1 = Start-Tool (Join-Path $site 'fakehost.exe')
        $host2 = Start-Tool 'node' @((Join-Path $site 'host.mjs'), $site.FullName, (Join-Path $site 'cert.pem'), (Join-Path $site 'key.pem'))
        $log = { try { (Invoke-WebRequest -Uri 'https://fakehost.test/log' -TimeoutSec 5).Content } catch { "no answer: $($_.Exception.Message)" } }
        $within = { param([int]$Seconds, [string]$What) for ($i = 0; $i -lt $Seconds; $i++) { if ((& $log) -match $What) { return $true }; Start-Sleep -Seconds 1 }; $false }
        if (-not (& $within 20 '"requests"')) { Add-Result 'unknown' 'the fake host answers' (& $log); return }

        # As when the user has chosen the file and agreed.
        New-Item -ItemType Directory -Force -Path $Data | Out-Null
        $run = Invoke-Tool $script:checker @($Worker, 'add', $Plugin, $Data) 60 'add the plugin of the tutorial' $checks
        Add-Check ($run.Code -eq 0 -and (Test-Path -LiteralPath (Join-Path $Data 'plugins.json'))) 'the plugin of the tutorial is added' $run.Text.Trim() $run.Log
        $tool = Start-Tool $Exe
        Start-Sleep -Seconds 4
        # As a person closes the window.
        $close = { $tool.Process.Refresh(); $tool.Process.CloseMainWindow() }
        $closed = & $close
        $run = Wait-Tool $tool 15 'the app without a link'
        Add-Check ($closed -and $run.Code -eq 0) 'the app closes when it has no link' "$($run.Text.Trim()) (code $($run.Code), after $($run.Seconds) s)" $run.Log
        $tool = Start-Tool $Exe
        Start-Sleep -Seconds 4
        # What the app says of itself. Its plugins it shows only in the window, so this is their file, which it has read at its start.
        $state = { @(foreach ($what in 'status', 'list') { "${what}: $((Invoke-Tool $Command @($what, '--json') 30 "$what with the plugin").Text.Trim())" }) -join '; ' }
        $run = Invoke-Tool $Command @('add', 'https://fakehost.test/f/1') 30 'add a link of the tutorial'
        Add-Check ($run.Code -eq 0) 'the app takes a link of the tutorial' "$($run.Text.Trim()) (code $($run.Code)); $(& $state)" $run.Log
        Add-Result 'note' 'the plugins of the app' (Get-Content -Raw -LiteralPath (Join-Path $Data 'plugins.json'))
        # "Start all", as the tutorial says. This plugin does not say whether a file is there, and only links that are surely there start by themselves.
        $run = Invoke-Tool $Command @('start') 30 'start the link of the tutorial'
        Add-Check ($run.Code -eq 0) 'and starts it' "$($run.Text.Trim()) (code $($run.Code))" $run.Log
        $asked = & $within 30 '/f/1/free'
        $workers = @(Get-Process -Name 'bdownloader-plugins' -ErrorAction SilentlyContinue).Count
        Add-Check $asked 'in the installed app the plugin of the tutorial asks for the page of its link' "$workers programs for plugin files; $(& $state)"
        Add-Check (& $within 60 '/captcha/') 'waits, and then asks for the captcha' "$(& $state); $(& $log)"

        # Killed while it has a program for plugin files, and started again. A file of ours in the container's folder shows whether that is a new one.
        $kept = @(Get-KeptContainers)
        $marks = @($kept | ForEach-Object { Join-Path $env:LOCALAPPDATA "Packages\$_\mark-of-the-trial" })
        foreach ($mark in $marks) { Set-Content -LiteralPath $mark -Value 'x' }
        $tool.Process.Kill($false)
        [void](Wait-Tool $tool 10 'the app is killed on purpose')
        for ($i = 0; $i -lt 30 -and (Get-Process -Name 'bdownloader-plugins' -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 100 }
        $left = @(Get-Process -Name 'bdownloader-plugins' -ErrorAction SilentlyContinue).Count
        Add-Check ($marks.Count -gt 0 -and $left -eq 0) 'when the app is killed, its programs for plugin files end' "$($marks.Count) containers before, $left programs after"
        $tool = Start-Tool $Exe
        for ($i = 0; $i -lt 100 -and @($marks | Where-Object { Test-Path -LiteralPath $_ }); $i++) { Start-Sleep -Milliseconds 100 }
        $old = @($marks | Where-Object { Test-Path -LiteralPath $_ })
        Add-Check ($marks.Count -gt 0 -and $old.Count -eq 0) 'its next start takes back what was left of them' "$($old.Count) of $($marks.Count) are still there"
        # It goes on with its link, and asks before it closes, as with every running download (scenario "Closing during downloads").
        for ($i = 0; $i -lt 20 -and (& $state) -notmatch '"running":1'; $i++) { Start-Sleep -Seconds 1 }
        $before = & $state
        $closed = & $close
        $ended = $tool.Process.WaitForExit(5000)
        Add-Check ($before -match '"running":1' -and $closed -and -not $ended) 'with a running link the app asks before it closes, and goes on' "before: $before; afterwards: $(& $state)"
        # Then the link waits for a captcha, and the program for its plugin still runs. Nothing is lost by closing now.
        for ($i = 0; $i -lt 60 -and (& $state) -notmatch '"captcha"'; $i++) { Start-Sleep -Seconds 1 }
        $before = & $state
        $workers = @(Get-Process -Name 'bdownloader-plugins' -ErrorAction SilentlyContinue).Count
        [void](& $close)
        $run = Wait-Tool $tool 30 'the app with a plugin'
        $tool = $null
        $kept = @(Get-KeptContainers)
        Add-Check ($run.Code -eq 0 -and $kept.Count -eq 0) 'with a link that waits for a captcha it closes, and nothing is left of its containers' "before: $before, $workers programs for plugin files; $($run.Text.Trim()) (code $($run.Code), after $($run.Seconds) s) $($kept -join ', ')" $run.Log
    } finally {
        foreach ($one in $tool, $host2, $host1) { if ($one) { [void](Wait-Tool $one 0 'end what the tutorial needed') } }
        [System.IO.File]::WriteAllText($names, $namesBefore)
        Remove-NetIPAddress -IPAddress $address -Confirm:$false -ErrorAction SilentlyContinue
        if ($trusted) { Remove-Item -LiteralPath "Cert:\LocalMachine\Root\$($trusted.Thumbprint)" -ErrorAction SilentlyContinue }
        Remove-Item -LiteralPath $site -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Format-Cell([string]$Text) {
    $one = ($Text -replace '\s+', ' ').Trim()
    if ($one.Length -gt 1000) { $one = $one.Substring(0, 1000) + '…' }
    $one -replace '&', '&amp;' -replace '<', '&lt;' -replace '\|', '\|' -replace '`', "'" -replace '@', '&#64;'
}

function Invoke-ReportPart {
    $rows = @(if (Test-Path -LiteralPath $Results) { Get-Content -LiteralPath $Results | ForEach-Object { $_ | ConvertFrom-Json } })
    $answers = @($rows | Where-Object { $_.answer -notin 'start', 'end' })
    $text = [System.Text.StringBuilder]::new()
    [void]$text.AppendLine("# Windows trial`n")
    [void]$text.AppendLine("Commit ``$env:GITHUB_SHA``, run $env:GITHUB_RUN_ID, $([DateTime]::UtcNow.ToString('yyyy-MM-dd HH:mm')) UTC.`n")
    $count = @('yes', 'no', 'unknown', 'note' | ForEach-Object { $a = $_; "$(@($answers | Where-Object { $_.answer -eq $a }).Count) $a" }) -join ', '
    [void]$text.AppendLine("$count. ``unknown`` means that the test itself did not work.`n")
    # The container is a run of its own.
    $parts = if ($rows | Where-Object { $_.part -eq 'container' }) { 'container', 'plugins' } else { 'install', 'parts', 'packages', 'programs', 'window', 'curl', 'app', 'msi' }
    foreach ($name in $parts) {
        $mine = @($rows | Where-Object { $_.part -eq $name })
        [void]$text.AppendLine("## $name`n")
        if (-not ($mine | Where-Object { $_.answer -eq 'end' })) { [void]$text.AppendLine("**This part did not finish, so answers are missing.**`n") }
        $shown = @($mine | Where-Object { $_.answer -notin 'start', 'end' })
        if (-not $shown) { continue }
        [void]$text.AppendLine("| Answer | Question | Detail |`n|---|---|---|")
        foreach ($row in $shown) {
            $answer = if ($row.answer -in 'no', 'unknown') { "**$($row.answer)**" } else { $row.answer }
            [void]$text.AppendLine("| $answer | $(Format-Cell $row.question) | $(Format-Cell $row.detail) |")
        }
        [void]$text.AppendLine()
    }
    [void]$text.AppendLine("## Ends of the logs of what failed`n")
    $failed = @($answers | Where-Object { $_.answer -in 'no', 'unknown' -and $_.log } | ForEach-Object log | Select-Object -Unique)
    foreach ($log in $failed) {
        $lines = @(Get-Content -LiteralPath (Join-Path $Logs $log) -Tail 40 | ForEach-Object { if ($_.Length -gt 300) { $_.Substring(0, 300) + '…' } else { $_ } })
        [void]$text.AppendLine("### $log`n`n~~~~~~text`n$($lines -join "`n")`n~~~~~~`n")
    }
    # Last, because a long log is cut at its start or in its middle.
    [void]$text.AppendLine("## Sums`n")
    foreach ($name in $parts) {
        $mine = @($rows | Where-Object { $_.part -eq $name })
        $sums = @('yes', 'no', 'unknown' | ForEach-Object { $a = $_; "$(@($mine | Where-Object { $_.answer -eq $a }).Count) $a" }) -join ', '
        [void]$text.AppendLine("- ${name}: $sums$(if (-not ($mine | Where-Object { $_.answer -eq 'end' })) { ', NOT FINISHED' })")
    }
    $report = $text.ToString()
    Set-Content -LiteralPath (Join-Path $Out 'report.md') -Value $report -Encoding utf8NoBOM
    # Into the log too, so that the whole answer can be read without the artifact.
    Write-Host $report
    if ($env:GITHUB_STEP_SUMMARY) {
        # GitHub drops a summary of more than 1 MiB.
        $short = if ($report.Length -gt 300000) { $report.Substring(0, 300000) + "`n~~~~~~`n`nCut here. The artifact has the rest." } else { $report }
        Set-Content -LiteralPath $env:GITHUB_STEP_SUMMARY -Value $short -Encoding utf8NoBOM
    }
}

if ($Part -eq 'report') { Invoke-ReportPart; exit 0 }
Add-Result 'start' $Part
switch ($Part) {
    'install' { Invoke-InstallPart }
    'parts' { Invoke-PartsPart }
    'packages' { Invoke-PackagesPart }
    'programs' { Invoke-ProgramsPart }
    'window' { Invoke-WindowPart }
    'curl' { Invoke-CurlPart }
    'app' { Invoke-AppPart }
    'msi' { Invoke-MsiPart }
    'container' { Invoke-ContainerPart }
    'plugins' { Invoke-PluginsPart }
}
Add-Result 'end' $Part
exit 0

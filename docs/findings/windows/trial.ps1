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
    [Parameter(Mandatory)][ValidateSet('install', 'packages', 'programs', 'window', 'curl', 'report')][string]$Part,
    [Parameter(Mandatory)][string]$Out,
    [Parameter(Mandatory)][string]$Work
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$PSNativeCommandUseErrorActionPreference = $false

# Blood 0.0.30, from its GitHub release. The checksum is the one in the release's SHA256SUMS.txt.
$BloodVersion = '0.0.30'
$BloodZip = 'cd2afe5aeeb4a63d72cf7800b27bb349a99b069ddbae7592852778dbf9fddbec'
$BloodCommit = 'c28f09053cb2fdabfd3bd6ee6aa8222ad3614309'
$InstallerSum = '65312de2da87419dd4a60c38e50d41441c3e292e21a97235ced05e5b0eee9c50'
$CurlVersion = '8.24.0'
$CurlSum = 'fc2186817a3966cc99567da5d7284bcd5ed0538d654a634f666ebeeeebe4b174'
# The archive that Blood's tls.awslc pins.
$AwslcName = 'awslc-5.19.0-1-windows-x64'
$AwslcSum = '8abe41202f62287f19b816838cccf3aa258d0e39f399bf1a2a77abac702524b3'

$Root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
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
        if ($line -match '^RESULT (yes|no|note) (.+?): (.*)$') {
            Add-Result $Matches[1] $Matches[2] $Matches[3] $Run.Log
            $n++
        }
    }
    if ($n -eq 0 -or $Run.Late -or $Run.Code -ne 0) {
        Add-Result 'unknown' "$Program, as a whole" "it gave $n answers and ended with code $($Run.Code)" $Run.Log
    }
}

function Get-Checked([string]$Url, [string]$Sum, [string]$To) {
    Invoke-WebRequest -Uri $Url -OutFile $To -MaximumRetryCount 3 -RetryIntervalSec 5
    $found = (Get-FileHash -LiteralPath $To -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($found -ne $Sum) { Remove-Item -LiteralPath $To; throw "wrong checksum for ${Url}: $found" }
}

function Get-Awslc {
    $folder = Join-Path $Work $AwslcName
    if (-not (Test-Path -LiteralPath $folder)) {
        $zip = Join-Path $Work 'awslc.zip'
        Get-Checked "https://github.com/anomalyco/awslc/releases/download/v5.19.0-1/$AwslcName.zip" $AwslcSum $zip
        Expand-Archive -LiteralPath $zip -DestinationPath $Work
    }
    $folder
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
    Add-Result 'note' "size of $Name" $mb
    Add-Result 'note' "DLLs of $Name that Windows may not have" $(if ($extra) { $extra -join ', ' } else { 'none' }) $run.Log
}

# Builds a trial program from a copy outside the repository, so that it is a project of its own.
function Build-Trial([string]$Name) {
    $folder = Join-Path $Work $Name
    if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder -Recurse -Force }
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $Name) -Destination $folder -Recurse
    $exe = Join-Path $folder "trial$Name.exe"
    $build = { Invoke-Tool 'blood' @('build', '--release', "trial$Name.main", '-o', $exe) 420 "build $Name" $folder }
    $run = & $build
    if ($run.Text -match 'failed to download native archive') {
        Add-Result 'no' 'Blood downloads AWS-LC by itself' (Get-Gist $run) $run.Log
        $slot = Join-Path $env:BLOOD_PKG_CACHE "native/$AwslcSum"
        New-Item -ItemType Directory -Force -Path $slot | Out-Null
        Copy-Item -Path (Join-Path (Get-Awslc) '*') -Destination $slot -Recurse -Force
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
        $name = "blood-$BloodVersion-windows-x86_64.zip"
        $zip = Join-Path $Work $name
        Get-Checked "https://github.com/anomalyco/blood/releases/download/v$BloodVersion/$name" $BloodZip $zip
        Add-Result 'yes' "download Blood $BloodVersion and check it" $BloodZip
        # Blood's own installer, at the commit of the release. It also keeps the file times that Blood
        # needs to trust its bundled proof of `std`.
        $script = Join-Path $Work 'install.ps1'
        Get-Checked "https://raw.githubusercontent.com/anomalyco/blood/$BloodCommit/tools/install/install.ps1" $InstallerSum $script
        $sums = Join-Path $Work 'SHA256SUMS.txt'
        Set-Content -LiteralPath $sums -Value "$BloodZip  $name" -Encoding utf8NoBOM
        $home2 = Join-Path $Work 'blood'
        $run = Invoke-Tool 'pwsh' @('-NoProfile', '-File', $script, '-ArchivePath', $zip, '-ChecksumsPath', $sums,
            '-ExpectedSha256', $BloodZip, '-InstallRoot', $home2, '-NoPathUpdate') 180 'install'
        Add-Run "Blood's own installer" $run
        $bin = Join-Path $home2 'bin'
        if (-not (Test-Path -LiteralPath (Join-Path $bin 'blood.exe'))) {
            $plain = Join-Path $Work 'blood-unpacked'
            Expand-Archive -LiteralPath $zip -DestinationPath $plain
            $bin = Join-Path $plain 'bin'
        }
        Add-Content -LiteralPath $env:GITHUB_PATH -Value $bin -Encoding utf8NoBOM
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
        New-Item -ItemType Directory -Force -Path $copy | Out-Null
        foreach ($folder in 'pkg', 'apps') { Copy-Item -LiteralPath (Join-Path $Root $folder) -Destination $copy -Recurse }
        $text = Get-Content -Raw -LiteralPath (Join-Path $Root 'workspace.blood')
        Set-Content -LiteralPath (Join-Path $copy 'workspace.blood') -Value ($text -replace '(?m)^\s*"\."\r?\n', '') -Encoding utf8NoBOM
        Add-Run 'lock our own packages alone' (Invoke-Tool 'blood' @('pkg', 'lock') 180 'lock' $copy)
    }
    foreach ($folder in Get-ChildItem -Path (Join-Path $copy 'pkg/*'), (Join-Path $copy 'apps/*') -Directory) {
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
        foreach ($case in @(
                @{ Share = [System.IO.FileShare]::Read; Ms = -1; Question = 'save over a file that another program keeps open' },
                @{ Share = [System.IO.FileShare]::Read; Ms = 1000; Question = 'save over a file that another program has open for a second' },
                @{ Share = [System.IO.FileShare]'ReadWrite, Delete'; Ms = -1; Question = 'save over a file that another program keeps open and shares' })) {
            $file = Join-Path $state 'busy.json'
            Set-Content -LiteralPath $file -Value 'one'
            Remove-Item -LiteralPath (Join-Path $state 'busy.json.tmp') -Force -ErrorAction SilentlyContinue
            $handle = [System.IO.File]::Open($file, 'Open', 'Read', $case.Share)
            try {
                $tool = Start-Tool $exe @('busy', $state, $case.Question)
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

function Invoke-WindowPart {
    Add-Type -AssemblyName System.Drawing
    Add-Type -Namespace Trial -Name Win -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect box);
[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr canvas, uint flags);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
'@
    [void][Trial.Win]::SetProcessDPIAware()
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
    $source = Join-Path $Work "curl-$CurlVersion"
    Ask 'libcurl source' {
        $archive = Join-Path $Work 'curl.tar.xz'
        $tag = $CurlVersion -replace '\.', '_'
        Get-Checked "https://github.com/curl/curl/releases/download/curl-$tag/curl-$CurlVersion.tar.xz" $CurlSum $archive
        # Windows' own tar: the one from Git takes C: for the name of a host.
        $run = Invoke-Tool (Join-Path $env:SystemRoot 'System32/tar.exe') @('-xf', $archive, '-C', $Work) 120 'unpack curl'
        Add-Run "unpack curl $CurlVersion" $run
        Copy-Item -LiteralPath (Join-Path $source 'COPYING') -Destination (Join-Path $Out 'curl-licence.txt')
        Copy-Item -Path (Join-Path (Get-Awslc) 'licenses/*aws-lc') -Destination $Out
    }
    foreach ($tls in 'awslc', 'schannel') {
        Ask "libcurl with $tls" {
            $build = Join-Path $Work "curl-$tls"
            $options = @('-C', (Join-Path $PSScriptRoot 'curl/options.cmake'), '-S', $source, '-B', $build, '-A', 'x64')
            $libs = @()
            if ($tls -eq 'awslc') {
                # CMake looks for OpenSSL by these names.
                $openssl = Join-Path $Work 'openssl'
                New-Item -ItemType Directory -Force -Path (Join-Path $openssl 'lib') | Out-Null
                $awslc = Get-Awslc
                Copy-Item -LiteralPath (Join-Path $awslc 'include') -Destination $openssl -Recurse -Force
                Copy-Item -LiteralPath (Join-Path $awslc 'lib/anomaly_awslc_crypto.lib') -Destination (Join-Path $openssl 'lib/libcrypto.lib')
                Copy-Item -LiteralPath (Join-Path $awslc 'lib/anomaly_awslc_ssl.lib') -Destination (Join-Path $openssl 'lib/libssl.lib')
                $options += @('-DCURL_USE_OPENSSL=ON', "-DOPENSSL_ROOT_DIR=$($openssl -replace '\\', '/')")
                $libs = @((Join-Path $openssl 'lib/libssl.lib'), (Join-Path $openssl 'lib/libcrypto.lib'))
            } else {
                $options += @('-DCURL_USE_SCHANNEL=ON', '-DCURL_USE_OPENSSL=OFF')
            }
            $run = Invoke-Tool 'cmake' $options 300 "configure $tls"
            Add-Run "configure libcurl with $tls" $run
            if ($run.Code -ne 0) { return }
            $run = Invoke-Tool 'cmake' @('--build', $build, '--config', 'Release', '--parallel') 420 "build $tls"
            Add-Run "build libcurl with $tls" $run
            $lib = Get-ChildItem -Path $build -Recurse -Filter 'libcurl*.lib' | Select-Object -First 1
            if (-not $lib) { return }
            Add-Result 'note' "size of the libcurl library with $tls" ('{0:n2} MB' -f ($lib.Length / 1MB))
            $exe = Join-Path $Work "probe-$tls.exe"
            $system = 'ws2_32', 'crypt32', 'advapi32', 'bcrypt', 'iphlpapi', 'secur32', 'user32' | ForEach-Object { "-l$_" }
            $run = Invoke-Tool 'clang' (@('-O2', '-fuse-ld=lld', '-fms-runtime-lib=dll', '-DCURL_STATICLIB', '-I', (Join-Path $source 'include'),
                    (Join-Path $PSScriptRoot 'curl/probe.c'), $lib.FullName) + $libs + $system + @('-o', $exe)) 120 "link $tls"
            Add-Run "link a program with libcurl and $tls" $run
            if ($run.Code -ne 0) { return }
            Add-Measure "a program with libcurl and $tls" $exe
            Add-Reported "libcurl with $tls" (Invoke-Tool $exe @($tls) 90 "run $tls")
        }
    }
    Ask 'our shim' {
        $object = Join-Path $Work 'shim.obj'
        $run = Invoke-Tool 'clang' @('-std=c11', '-DCURL_STATICLIB', '-c', '-I', (Join-Path $source 'include'), (Join-Path $Root 'pkg/curl/shim.c'), '-o', $object) 60 'shim'
        Add-Run 'pkg/curl/shim.c compiles as it is' $run
    }
}

function Format-Cell([string]$Text) {
    $one = ($Text -replace '\s+', ' ').Trim()
    if ($one.Length -gt 400) { $one = $one.Substring(0, 400) + '…' }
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
    foreach ($name in 'install', 'packages', 'programs', 'window', 'curl') {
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
    $report = $text.ToString()
    Set-Content -LiteralPath (Join-Path $Out 'report.md') -Value $report -Encoding utf8NoBOM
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
    'packages' { Invoke-PackagesPart }
    'programs' { Invoke-ProgramsPart }
    'window' { Invoke-WindowPart }
    'curl' { Invoke-CurlPart }
}
Add-Result 'end' $Part
exit 0

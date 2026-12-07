@echo off
rem Balsada one-click installer. Double-click to install or update Balsada.
rem The rest of this file, after the marker line, is a PowerShell script; open it in Notepad to read it.
set "BALSADA_SETUP=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = [IO.File]::ReadAllText($env:BALSADA_SETUP); $m = [char]10 + '#PS' + '#'; $i = $s.IndexOf($m); Invoke-Expression $s.Substring($i + $m.Length)"
exit /b %errorlevel%
#PS#
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Host.UI.RawUI.WindowTitle = 'Balsada Setup'

$Repo = 'slipshadow/Balsada'
$InstallDir = Join-Path $env:LOCALAPPDATA 'Programs\Balsada'
# Test mode (for developers): install into another folder, put shortcuts there, and don't open the app.
$TestMode = [bool]$env:BALSADA_SETUP_TEST_DIR
if ($TestMode) { $InstallDir = $env:BALSADA_SETUP_TEST_DIR }

function Say([string]$Text, [string]$Color = 'Gray') { Write-Host $Text -ForegroundColor $Color }
function Step([string]$Text) { Write-Host ''; Write-Host "== $Text" -ForegroundColor Cyan }
function Quit([int]$Code) { Write-Host ''; Read-Host 'Press Enter to close' | Out-Null; exit $Code }
function Fail([string]$Text) { Write-Host ''; Write-Host $Text -ForegroundColor Red; Quit 1 }
function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Node-Ok {
  try { $v = (& node --version 2>$null) | Out-String } catch { return $false }
  return ($v -match 'v(\d+)\.' -and [int]$Matches[1] -ge 20)
}
function Python-Ok {
  # "python" can be the Microsoft Store placeholder, which prints nothing; check for a real Python 3.11+.
  try { $v = (& python --version 2>&1) | Out-String } catch { return $false }
  return ($v -match 'Python 3\.(\d+)' -and [int]$Matches[1] -ge 11)
}
function Run([string]$What, [scriptblock]$Cmd) {
  & $Cmd
  if ($LASTEXITCODE -ne 0) { Fail "$What failed (see the messages above). Close this window and double-click Balsada-Setup.bat to try again." }
}

Say 'Balsada Setup' White
Say '-------------'
Say "This installs Balsada for your Windows user in:"
Say "  $InstallDir"
Say ''
Say 'It will:'
Say '  - install Node.js LTS and Python 3.12 with winget, if you do not have them (by continuing you'
Say '    accept their licenses; Windows may ask for permission)'
Say '  - download the latest Balsada release from GitHub'
Say '  - install its packages and build it (a few minutes)'
Say '  - add Balsada to your Desktop and Start menu, then open it'
Say ''
Say 'When Balsada first opens it downloads its default model (10.7 GB). Your chats stay on this PC.'
Say ''
Read-Host 'Press Enter to install, or close this window to cancel' | Out-Null

# ---------------------------------------------------------------- disk space
$drive = (Get-Item $env:LOCALAPPDATA).PSDrive
$freeGB = [math]::Round($drive.Free / 1GB, 1)
if ($freeGB -lt 15) {
  Say ''
  Say "Only $freeGB GB is free on drive $($drive.Name):. Balsada needs about 15 GB with its default model." Yellow
  $a = Read-Host 'Install anyway? (y/n)'
  if ($a -notmatch '^[Yy]') { Quit 0 }
}

# ---------------------------------------------------------------- Node.js and Python
Refresh-Path
$needNode = -not (Node-Ok)
$needPython = -not (Python-Ok)
if ($needNode -or $needPython) {
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Fail ("winget (Windows Package Manager) was not found, so Node.js and Python can't be installed automatically.`n" +
          "Install them yourself, then run this again:`n" +
          "  Node.js LTS: https://nodejs.org`n" +
          "  Python 3.12: https://www.python.org/downloads/  (tick 'Add python.exe to PATH')")
  }
}
if ($needNode) {
  Step 'Installing Node.js LTS'
  & winget install --id OpenJS.NodeJS.LTS -e --source winget --silent --accept-package-agreements --accept-source-agreements
  Refresh-Path
  if (-not (Node-Ok)) { Fail 'Node.js did not install. Install it from https://nodejs.org, then run this again.' }
}
if ($needPython) {
  Step 'Installing Python 3.12'
  & winget install --id Python.Python.3.12 -e --source winget --silent --accept-package-agreements --accept-source-agreements `
    --override '/quiet InstallAllUsers=0 PrependPath=1 Include_launcher=1'
  Refresh-Path
  if (-not (Python-Ok)) {
    Fail ("Python did not install or is not on PATH. Install Python 3.12 from https://www.python.org/downloads/`n" +
          "(tick 'Add python.exe to PATH'), then run this again.")
  }
}
$nodeV = ((& node --version) | Out-String).Trim()
$pyV = ((& python --version) | Out-String).Trim()
Say "Found Node.js $nodeV and $pyV" Green

# ---------------------------------------------------------------- download
Step 'Downloading Balsada'
$tag = $null
try { $tag = (Invoke-RestMethod "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ 'User-Agent' = 'Balsada-Setup' }).tag_name } catch {}
if ($tag) { $zipUrl = "https://github.com/$Repo/archive/refs/tags/$tag.zip"; Say "Version $tag" }
else { $zipUrl = "https://github.com/$Repo/archive/refs/heads/main.zip"; Say 'Could not read the latest release; using the newest code instead.' Yellow }

$work = Join-Path $env:TEMP ('balsada-setup-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $work | Out-Null
try {
  $zip = Join-Path $work 'balsada.zip'
  try { Invoke-WebRequest $zipUrl -OutFile $zip -UseBasicParsing } catch { Fail "Download failed: $($_.Exception.Message)`nCheck your internet connection and try again." }
  Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $work 'x') -Force
  $src = Get-ChildItem (Join-Path $work 'x') -Directory | Select-Object -First 1
  if (-not $src -or -not (Test-Path (Join-Path $src.FullName 'Start-Balsada.bat'))) { Fail 'The download does not look like Balsada. Please report this on GitHub.' }

  # ---------------------------------------------------------------- copy (an update keeps your data)
  $updating = Test-Path (Join-Path $InstallDir 'package.json')
  Step $(if ($updating) { 'Updating Balsada (your chats, memories and settings in data\ are kept)' } else { 'Installing Balsada' })
  New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
  $oldLock = Join-Path $InstallDir 'package-lock.json'
  $oldHash = if (Test-Path $oldLock) { (Get-FileHash $oldLock).Hash } else { '' }
  # Copy new files over the old ones. data\ (chats, memories, settings) and node_modules\ are never touched here.
  & robocopy $src.FullName $InstallDir /E /XD data node_modules /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { Fail "Copying files failed (robocopy code $LASTEXITCODE)." }
  $LASTEXITCODE = 0
  # The window is rebuilt for every version; packages are reinstalled only if they changed.
  Remove-Item (Join-Path $InstallDir 'dist') -Recurse -Force -ErrorAction SilentlyContinue
  if ($updating -and $oldHash -ne (Get-FileHash $oldLock).Hash) {
    Remove-Item (Join-Path $InstallDir 'node_modules') -Recurse -Force -ErrorAction SilentlyContinue
  }
} finally {
  Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}

# ---------------------------------------------------------------- packages and build
Set-Location $InstallDir
if (-not (Test-Path 'node_modules\electron\dist\electron.exe')) {
  Step 'Installing app packages (this takes a few minutes)'
  Run 'Installing app packages' { & npm ci --no-audit --no-fund }
}
if (-not (Test-Path 'node_modules\electron\dist\electron.exe')) {
  Step 'Downloading the Electron window runtime'
  Run 'Downloading Electron' { & node node_modules\electron\install.js }
}
Step 'Building the window'
Run 'Building the window' { & npm run build:web }
Step 'Installing Python packages'
Run 'Installing Python packages' { & python -m pip install --disable-pip-version-check -r backend\requirements.txt }

# ---------------------------------------------------------------- shortcuts
Step 'Adding shortcuts'
$shell = New-Object -ComObject WScript.Shell
$icon = Join-Path $InstallDir 'node_modules\electron\dist\electron.exe'
$places = if ($TestMode) { @($InstallDir) } else { @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) }
foreach ($dir in $places) {
  $lnk = $shell.CreateShortcut((Join-Path $dir 'Balsada.lnk'))
  $lnk.TargetPath = Join-Path $InstallDir 'Start-Balsada.bat'
  $lnk.WorkingDirectory = $InstallDir
  $lnk.WindowStyle = 7  # start minimized: the black window only shows startup messages
  if (Test-Path $icon) { $lnk.IconLocation = "$icon,0" }
  $lnk.Description = 'Balsada'
  $lnk.Save()
}
Say 'Desktop and Start menu shortcuts added.' Green

# ---------------------------------------------------------------- done
Write-Host ''
Say 'Balsada is installed.' Green
Say 'Next time, open it from the Balsada shortcut on your Desktop or in the Start menu.'
Say 'To update later, download and run the newest Balsada-Setup.bat; your data is kept.'
Say ''
if ($TestMode) { Say 'Test mode: not opening Balsada.'; exit 0 }
Say 'Opening Balsada now...'
Start-Process -FilePath (Join-Path $InstallDir 'Start-Balsada.bat') -WorkingDirectory $InstallDir -WindowStyle Minimized
Start-Sleep -Seconds 3
exit 0

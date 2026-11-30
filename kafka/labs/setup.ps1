# Kafka Kitchen: one-command lab setup for Windows (PowerShell 5.1 or 7).
#
#   irm https://raw.githubusercontent.com/mani-bellan/concept-playgrounds/main/kafka/labs/setup.ps1 | iex
#
# Run it from an empty folder to download the labs into .\kafka-labs, or from inside the labs
# folder to set up that copy. It starts a Confluent Kafka broker in Docker Desktop, creates a
# Python environment with the client, and checks that Python can reach Kafka. Safe to run again.

$Repo = "mani-bellan/concept-playgrounds"
$Ref = if ($env:KITCHEN_REF) { $env:KITCHEN_REF } else { "main" }
$Dir = if ($env:KITCHEN_DIR) { $env:KITCHEN_DIR } else { "kafka-labs" }
$OnWindows = $env:OS -eq "Windows_NT"

function Say($t) { Write-Host "> $t" -ForegroundColor DarkYellow }
function Ok($t) { Write-Host "OK $t" -ForegroundColor Green }
function Fail($t, $hint) {
  Write-Host "X  $t" -ForegroundColor Red
  if ($hint) { Write-Host "   $hint" }
  throw "Setup stopped: $t"
}
# Run a program and return its exit code, without PowerShell turning its stderr into errors.
function Run([string]$exe, [string[]]$argv) {
  $old = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try { & $exe @argv 2>&1 | Out-Null } catch { }
  $ErrorActionPreference = $old
  return $LASTEXITCODE
}

function Setup-Kitchen {
  Write-Host ""
  Write-Host "  Kafka Kitchen - lab setup"
  Write-Host ""

  # 1. The labs: use this folder if it holds them, otherwise download them.
  $moved = $null
  if ((Test-Path check.py) -and (Test-Path docker-compose.yml)) {
    Ok "Using the labs in $((Get-Location).Path)"
  } elseif (Test-Path (Join-Path $Dir "check.py")) {
    Set-Location $Dir; $moved = $Dir
    Ok "Using the labs in $((Get-Location).Path)"
  } else {
    Say "Downloading the labs into .\$Dir"
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ("kitchen-" + [guid]::NewGuid())
    New-Item -ItemType Directory -Path $tmp | Out-Null
    Invoke-WebRequest -UseBasicParsing "https://codeload.github.com/$Repo/zip/$Ref" -OutFile (Join-Path $tmp "labs.zip")
    Expand-Archive (Join-Path $tmp "labs.zip") -DestinationPath $tmp
    New-Item -ItemType Directory -Force -Path $Dir | Out-Null
    Copy-Item -Recurse -Force (Join-Path $tmp "concept-playgrounds-$Ref/kafka/labs/*") $Dir
    Remove-Item -Recurse -Force $tmp
    Set-Location $Dir; $moved = $Dir
    Ok "Downloaded the labs to $((Get-Location).Path)"
  }

  # 2. Docker, running, with Compose.
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Fail "Docker isn't installed." "Install Docker Desktop from https://docs.docker.com/get-started/get-docker/ and run this again."
  }
  if ((Run docker @("info")) -ne 0) {
    Say "Waiting for Docker to start..."
    for ($i = 0; $i -lt 30 -and (Run docker @("info")) -ne 0; $i++) { Start-Sleep 2 }
    if ((Run docker @("info")) -ne 0) { Fail "Docker is installed but not running." "Start Docker Desktop, wait until it says it's running, then run this again." }
  }
  if ((Run docker @("compose", "version")) -ne 0) { Fail "Docker Compose isn't available." "Update Docker Desktop; it includes 'docker compose'." }
  Ok "Docker is running"

  # 3. Port 9092 must be free, unless it's our own broker.
  $ours = (docker ps --format "{{.Names}}") -contains "kitchen-broker"
  if (-not $ours) {
    $busy = $false
    try { $c = New-Object Net.Sockets.TcpClient; $c.Connect("127.0.0.1", 9092); $busy = $true; $c.Close() } catch { }
    if ($busy) { Fail "Something else is already using port 9092." "Stop the other Kafka (or whatever uses that port) and run this again." }
  }

  # 4. Start the broker and wait until it's healthy.
  # Reuse a healthy broker from any copy of the labs; otherwise start this one.
  $healthy = docker ps --filter "name=^kitchen-broker$" --filter "health=healthy" --format "{{.Names}}"
  if (-not $healthy) {
    Say "Starting Kafka (the first time downloads about 1 GB, so give it a few minutes)..."
    Run docker @("rm", "-f", "kitchen-broker") | Out-Null   # a stopped broker from an older copy of the labs
    if ((Run docker @("compose", "up", "-d", "--wait")) -ne 0) { Fail "Kafka didn't start." "Run 'docker compose up -d --wait' in this folder to see why." }
  }
  Ok "Kafka is running on localhost:9092"

  # 5. Python 3.9+ with the Confluent client, in .venv.
  $py = $null
  foreach ($cand in @(@("py", "-3"), @("python"), @("python3"))) {
    if (-not (Get-Command $cand[0] -ErrorAction SilentlyContinue)) { continue }
    $rest = @($cand | Select-Object -Skip 1)
    if ((Run $cand[0] ($rest + @("-c", "import sys; sys.exit(sys.version_info < (3, 9))"))) -eq 0) { $py = $cand; break }
  }
  if (-not $py) { Fail "Python 3.9 or newer isn't installed." "Install it from https://www.python.org/downloads/ (tick 'Add python.exe to PATH') and run this again." }
  $venvPy = if ($OnWindows) { ".venv\Scripts\python.exe" } else { ".venv/bin/python" }
  if (-not (Test-Path $venvPy)) {
    $rest = @($py | Select-Object -Skip 1)
    if ((Run $py[0] ($rest + @("-m", "venv", ".venv"))) -ne 0) { Fail "Couldn't create the Python environment (.venv)." }
  }
  if ((Run $venvPy @("-m", "pip", "install", "-q", "--disable-pip-version-check", "-r", "requirements.txt")) -ne 0) {
    Fail "Couldn't install the Python client." "Run '$venvPy -m pip install -r requirements.txt' to see why."
  }
  Ok "Python client installed"

  # 6. Prove Python can reach Kafka.
  & $venvPy -c "from kitchen import admin, require_kafka; require_kafka(); print('OK Python can talk to Kafka:', len(admin().list_topics(timeout=10).brokers), 'broker')"
  if ($LASTEXITCODE -ne 0) { Fail "Python couldn't reach Kafka." }

  Write-Host ""
  Write-Host "  The kitchen is open. Next:"
  if ($moved) { Write-Host "    (this window is now in $((Get-Location).Path))" }
  if ($OnWindows) { Write-Host "    .venv\Scripts\Activate.ps1      (if Windows blocks it: Set-ExecutionPolicy -Scope Process Bypass)" }
  else { Write-Host "    . .venv/bin/activate" }
  Write-Host "    open lab0_setup.py, fill in the TODOs, then run:  python check.py 0"
  Write-Host "  When you're done for the day:  docker compose down"
  Write-Host ""
}

# Run in a function so a failure stops setup without closing the learner's PowerShell window.
$ErrorActionPreference = "Stop"
try { Setup-Kitchen } catch { if ("$_" -notlike "Setup stopped*") { Write-Host "X  $_" -ForegroundColor Red } }

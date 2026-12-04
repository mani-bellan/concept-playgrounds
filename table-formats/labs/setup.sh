#!/usr/bin/env bash
# Table Format X-Ray: one-command lab setup for macOS and Linux (and Windows inside WSL).
#
#   curl -fsSL https://raw.githubusercontent.com/mani-bellan/concept-playgrounds/main/table-formats/labs/setup.sh | bash
#
# Run it from an empty folder to download the labs into ./table-labs, or from inside the labs
# folder to set up that copy. It checks Java, creates a Python environment with PySpark,
# delta-spark, and pyiceberg, downloads the Delta and Hudi jars once, and checks that Spark can
# write a Delta table and a Hudi table. Safe to run again.
#
# Options: --system  install into the current Python instead of .venv (used by Codespaces)
set -euo pipefail

REPO="mani-bellan/concept-playgrounds"
REF="${XRAY_REF:-main}"
DIR="${XRAY_DIR:-table-labs}"
SYSTEM=0
MOVED=""
[ "${1:-}" = "--system" ] && SYSTEM=1

say() { printf '\033[1;36m▸\033[0m %s\n' "$*"; }
ok() { printf '\033[1;32m✓\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m✗ %s\033[0m\n' "$1"; [ -n "${2:-}" ] && printf '  %s\n' "$2"; exit 1; }

echo
echo "  Table Format X-Ray · lab setup"
echo

# 1. The labs: use this folder if it holds them, otherwise download them.
if [ -f check.py ] && [ -f lakehouse.py ]; then
  ok "Using the labs in $(pwd)"
elif [ -f "$DIR/check.py" ]; then
  cd "$DIR"
  MOVED="$DIR"
  ok "Using the labs in $(pwd)"
else
  command -v curl >/dev/null || fail "curl is needed to download the labs."
  say "Downloading the labs into ./$DIR"
  mkdir -p "$DIR"
  curl -fsSL "https://codeload.github.com/$REPO/tar.gz/$REF" | tar -xz -C "$DIR" --strip-components=3 "concept-playgrounds-$REF/table-formats/labs"
  cd "$DIR"
  MOVED="$DIR"
  ok "Downloaded the labs to $(pwd)"
fi

# 2. Java 17 or newer, which Spark 4 runs on.
command -v java >/dev/null || fail "Java isn't installed." "Install Java 17 or newer from https://adoptium.net/ and run this again."
JV=$(java -version 2>&1 | head -n 1 | sed -E 's/.*version "([0-9]+).*/\1/')
case "$JV" in ''|*[!0-9]*) JV=0 ;; esac
[ "$JV" -ge 17 ] || fail "Spark 4 needs Java 17 or newer; you have: $(java -version 2>&1 | head -n 1)" "Install a newer one from https://adoptium.net/ and run this again."
ok "Java $JV"

# 3. Python 3.10+ with PySpark, delta-spark, and pyiceberg.
PY=""
for p in python3 python; do
  if command -v "$p" >/dev/null && "$p" -c 'import sys; sys.exit(sys.version_info < (3, 10))' 2>/dev/null; then PY="$p"; break; fi
done
[ -n "$PY" ] || fail "Python 3.10 or newer isn't installed." "Install it from https://www.python.org/downloads/ and run this again."
say "Installing PySpark, delta-spark, and pyiceberg (about 450 MB the first time)…"
if [ "$SYSTEM" = 1 ]; then
  "$PY" -m pip install -q --disable-pip-version-check -r requirements.txt
else
  [ -x .venv/bin/python ] || "$PY" -m venv .venv
  PY=.venv/bin/python
  "$PY" -m pip install -q --disable-pip-version-check -r requirements.txt
fi
ok "Python packages installed ($("$PY" -c 'import pyspark, delta, pyiceberg; from importlib.metadata import version; print("pyspark", pyspark.__version__, "· delta-spark", version("delta-spark"), "· pyiceberg", pyiceberg.__version__)'))"

# 4. Download the Delta and Hudi jars once (Spark caches them in ~/.ivy2), and prove each format writes.
LOG="$(pwd)/lake/setup.log"
mkdir -p lake
: >"$LOG"
spark_failed() { tail -n 25 "$LOG"; fail "Spark couldn't write the table." "The lines above say why (full log: $LOG)."; }
say "Starting Spark with Delta, then with Hudi (the first time downloads about 150 MB of jars)…"
"$PY" - 2>>"$LOG" <<'PY' || spark_failed
from lakehouse import LAKE, delta_spark, fresh, orders_df
path = fresh(LAKE / "setup" / "delta")
spark = delta_spark("setup")
orders_df(spark).write.format("delta").save(str(path))
n = spark.read.format("delta").load(str(path)).count()
print(f"\033[1;32m✓\033[0m Spark {spark.version} wrote a Delta table ({n} rows)")
PY
"$PY" - 2>>"$LOG" <<'PY' || spark_failed
import shutil
from lakehouse import LAKE, fresh, hudi_spark, orders_df
path = fresh(LAKE / "setup" / "hudi")
spark = hudi_spark("setup")
opts = {"hoodie.table.name": "orders", "hoodie.datasource.write.recordkey.field": "order_id", "hoodie.datasource.write.partitionpath.field": "order_date"}
orders_df(spark).write.format("hudi").options(**opts).mode("append").save(str(path))
n = spark.read.format("hudi").load(str(path)).count()
print(f"\033[1;32m✓\033[0m Spark wrote a Hudi table ({n} rows)")
shutil.rmtree(LAKE / "setup", ignore_errors=True)
PY

echo
echo "  The lake is ready. Next:"
[ -z "$MOVED" ] || echo "    cd $MOVED"
[ "$SYSTEM" = 1 ] || echo "    source .venv/bin/activate"
echo "    open lab0_first_table.py, fill in the TODOs, then run:  python check.py 0"
echo

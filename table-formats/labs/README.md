# Table Format X-Ray labs

Five short labs that write real Delta Lake, Apache Iceberg, and Apache Hudi tables on your disk, in Python. Each matches a chapter of the [Table Format X-Ray](../) course. Delta and Hudi run on PySpark; the Iceberg lab uses pyiceberg and needs no Spark.

| Lab | File | You'll learn |
| --- | --- | --- |
| 0 | `lab0_first_table.py` | A folder of Parquet vs a Delta table: the first commit in `_delta_log/` |
| 1 | `lab1_delta_log.py` | Update and delete with deletion vectors, read every JSON commit, time travel |
| 2 | `lab2_iceberg_tree.py` | metadata.json, snapshots, manifests; partition evolution without a rewrite |
| 3 | `lab3_hudi_mor.py` | Merge-on-read log files, deltacommits, the read-optimized view, compaction |
| 4 | `lab4_cow_vs_mor.py` | Measure what copy-on-write and merge-on-read write, and pick a table type |

## Setup (once)

Pick one:

- **One click, nothing to install:** [Open in GitHub Codespaces](https://codespaces.new/mani-bellan/concept-playgrounds?quickstart=1&devcontainer_path=.devcontainer%2Ftable-formats%2Fdevcontainer.json). VS Code opens in your browser with Java, PySpark, delta-spark, pyiceberg, and the Hudi jars ready, in this folder. Needs a free GitHub account.
- **One command on macOS or Linux:** install [Java 17 or newer](https://adoptium.net/) and Python 3.10 or newer, then run this in an empty folder. It downloads the labs, installs the packages in `.venv`, fetches the Delta and Hudi jars once, and writes a Delta and a Hudi table to prove Spark works. Safe to run again.

  ```sh
  # macOS, Linux, or Windows inside WSL
  curl -fsSL https://raw.githubusercontent.com/mani-bellan/concept-playgrounds/main/table-formats/labs/setup.sh | bash
  ```

  On Windows, use WSL or Codespaces: Spark on plain Windows needs extra Hadoop binaries (`winutils.exe`) to write local files.

- **By hand:**

  ```sh
  npx degit mani-bellan/concept-playgrounds/table-formats/labs table-labs   # or download the repo
  cd table-labs
  java -version                         # 17 or newer
  python3 -m venv .venv
  source .venv/bin/activate
  pip install -r requirements.txt       # pyspark 4.1, delta-spark 4.3, pyiceberg 0.12
  ```

  The first lab that starts Spark downloads the Delta and Hudi jars (about 150 MB) into `~/.ivy2`.

## Each lab

1. Open the lab file and fill in the `TODO`s. Each has a hint.
2. Run `python check.py <lab number>`. It runs your functions on a fresh table under `lake/check/`, then reads the files on disk itself and explains anything that's wrong.
3. When it passes, it prints an unlock code. Paste it on the Labs page for points and badges.

Run the lab file itself (`python lab1_delta_log.py`) to see the table's files and what each step did. Every lab writes under `lake/`; delete that folder to start fresh.

Stuck? `solutions/` has a worked answer for each lab, and `python check.py <n> --solution` checks it.

## Handy snippets

```python
from lakehouse import tree, LAKE
tree(LAKE / "lab1" / "orders")            # every file, with its size

# Delta: the history, one row per commit
spark.sql(f"DESCRIBE HISTORY delta.`{LAKE / 'lab1' / 'orders'}`").show(truncate=False)

# Hudi: which commit and file each record came from (the _hoodie_* meta columns)
spark.read.format("hudi").load(str(LAKE / "lab3" / "orders")) \
    .select("_hoodie_commit_time", "_hoodie_file_name", "order_id", "status").show(truncate=False)

# Iceberg (pyiceberg): snapshots, manifests, and data files as tables
print(table.inspect.snapshots())
print(table.inspect.files())
```

## For maintainers

`lakehouse.py` holds shared helpers, including the Spark sessions (Delta and Hudi each need their own, because each replaces Spark's catalog). `check.py` holds every check and the unlock codes, which must match `../src/labs-data.js` (the web tests check this). `setup.sh` is the one-command setup, and `.devcontainer/table-formats/` at the repo root is the Codespaces setup (it runs `setup.sh --system`). CI sets up with `setup.sh` and in the Codespaces container, and runs every lab solution; see `.github/workflows/table-formats.yml`.

Versions are pinned in `requirements.txt` and `lakehouse.py` (`hudi-spark4.1-bundle_2.13:1.2.1`). When you bump them, rerun every solution: the checks look at real file names and timeline entries, and the simulator in `../src/formats.js` should match what the new versions write.

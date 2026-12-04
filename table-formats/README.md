# Table Format X-Ray

A free, hands-on primer on open table formats for data engineers. QuickBite's orders now land in a lakehouse, and three teams picked three formats. Run the same operation on one small table in Delta Lake, Apache Iceberg, and Apache Hudi side by side, open every file each one writes, then build the tables for real in PySpark.

- **Home**: a live ticker of what each format writes, a warm-up ("one table, three formats": change one order and watch three file trees), and a glossary that maps the same 14 ideas across formats (a Delta commit = an Iceberg snapshot = a Hudi instant).
- **Course**: five chapters, about 37 minutes plus labs: why table formats exist; Delta's transaction log; Iceberg's metadata tree; Hudi's timeline and file groups; copy-on-write vs merge-on-read and choosing a format. Each has a lesson, everyday and data engineering examples, a primary source to read next, practice in the sandbox, incidents, a 2-question check, a lab, and sources.
- **Incidents**: eight problems data teams really hit. Make your call, then fix it in the simulator: a half-finished overwrite double counting, a file a minute (small files and OPTIMIZE), time travel failing after VACUUM, two writers conflicting, day partitions that should have been months (Iceberg partition evolution), a column rename that loses old values, a merge-on-read table nobody compacts, and the wrong table type for the workload. "Show the fix in code" gives the SQL or Python for each.
- **Sandbox**: the side-by-side playground (insert, update, delete, MERGE, add a column, change partitioning, compact, roll back, and clean up, in copy-on-write or merge-on-read; click any file to see what's inside with plain-English notes, and step along one time-travel slider (click a step or use the arrow keys) to see all three tables as they were after any step, including where cleanup or a rollback broke time travel), "Follow one query" (how each reader goes from metadata to the few data files it opens), and a copy-on-write vs merge-on-read comparison that counts files rewritten, files a reader opens, and storage used.
- **Guide**: "which format should I use?" Five questions and a recommendation with its reasons (Hudi for high-volume upserts and CDC, Delta for Spark and Databricks, Iceberg for many engines sharing tables), a side-by-side comparison, and interop with Delta UniForm and Apache XTable.
- **Labs**: five PySpark and pyiceberg labs that write real tables on your machine, set up in one click with GitHub Codespaces or one command (`setup.sh`, macOS and Linux). `check.py` reads the table on disk and prints a code that unlocks the lab only after your work passes. See [labs/README.md](labs/README.md).
- **Progress**: 49 points, eleven badges, and a share card. Progress stays in the browser.

The look is an engineering drawing: light by default (paper with a drafting grid, navy ink, red-pen marks for what an operation changed), with a dark blueprint theme, in Source Serif 4, IBM Plex Sans, and IBM Plex Mono.

It's a static site with no build step and no dependencies:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Deploy to Vercel as its own project with `table-formats/` as the root directory, like the other playgrounds. The labs run on the learner's machine, not on Vercel.

## Code

- `src/formats.js`: the simulator. One class per format writes the files and metadata each operation produces: Delta's `_delta_log/` commits, checkpoints, and deletion vectors; Iceberg's catalog pointer, metadata.json, manifest lists, manifests, and position delete files; Hudi's `.hoodie/timeline/` instants and file groups of base and log files. Rows are always read back from those files, so time travel and cleanup behave as they do for real
- `src/explain.js`: what's inside each file, with notes
- `src/playground.js`, `src/query.js` (Follow one query), `src/compare.js` (copy-on-write vs merge-on-read), `src/guide.js`
- `src/data.js`: warm-up, glossary, guide, and the eight incidents; `src/chapters.js`: chapters, quizzes, readings, and sources; `src/labs-data.js`: lab list and unlock codes
- `src/incidents.js` (one small simulator per incident), `src/sandbox.js`, `src/course.js`, `src/labs.js`, `src/progress.js`, `src/profile.js`, `src/app.js`, `src/ui.js`, `src/styles.css`
- `labs/`: setup script, lab exercises, worked solutions, and `check.py`
- `../.devcontainer/table-formats/`: the Codespaces setup

## Content accuracy

The simulator's file names, actions, and behaviour were checked against tables written by delta-spark 4.3.1, Apache Iceberg 1.12.0 on Spark 4.1.1, pyiceberg 0.12.0, and Apache Hudi 1.2.1 in December 2026. Some details it reproduces:

- Delta: `NNN.json` plus `NNN.crc` per commit, a checkpoint every 10 commits and after RESTORE, the first commit's actions in delta-spark's order, deletion vectors as `deletion_vector_<uuid>.bin` named by a Z85 id in the add action (reader 3, writer 7), no commit for an OPTIMIZE with nothing to do, VACUUM START and END commits, and `FILE_NOT_EXIST` when time travel needs a vacuumed file.
- Iceberg: `00000-<uuid>.metadata.json` per commit (with a REST, Hive, Glue, or JDBC catalog), `snap-<id>-1-<uuid>.avro` manifest lists, `<uuid>-mN.avro` manifests, Spark's data and `-deletes.parquet` file names, partition evolution that writes only metadata, and rollback that writes only a new metadata.json.
- Hudi: `.requested` and `.inflight` instants completed as `<instant>_<completion>.<action>`, base files `<fileId>_<writeToken>_<instant>.parquet`, log files `.<fileId>_<instant>.log.1_<writeToken>`, small-file handling that routes inserts into existing file groups, inline compaction of merge-on-read tables every 5 deltacommits (Spark's default), a cleaner that breaks time travel, and a changed partition field that forces a new table.

Sizes are scaled: real Hudi base files carry a bloom filter and start around 430 KB, so the simulator uses comparable sizes for all three formats instead.

- `node --test tests/` checks those names and behaviours, that all three formats return the same rows as a reference model for random sequences of operations in both write modes, that every incident starts broken and has exactly the fix its text describes, that chapters link every incident and lab, and that unlock codes match `labs/check.py`.
- The labs check the same things against the real libraries, and CI runs every lab solution (`.github/workflows/table-formats.yml`).

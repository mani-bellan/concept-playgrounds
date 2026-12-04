// The hands-on labs in labs/. check.py prints each code only after it has checked your table on disk.
// Keep codes in sync with labs/check.py (tests/ checks this).

export const labs = [
  { id: 0, title: "A folder vs a table", minutes: 15, file: "lab0_first_table.py", code: "TX0-FIRST-COMMIT", does: "Start Spark, write the orders as a plain Parquet folder and as a Delta table, and find the commit that makes the difference." },
  { id: 1, title: "Read the Delta log", minutes: 20, file: "lab1_delta_log.py", code: "TX1-TIME-TRAVEL", does: "Update and delete orders with deletion vectors on, count the actions in each JSON commit, and time travel back to version 0." },
  { id: 2, title: "Climb the Iceberg tree", minutes: 20, file: "lab2_iceberg_tree.py", code: "TX2-NEW-SPEC", does: "Create an Iceberg table with pyiceberg, delete a row, switch to monthly partitions without a rewrite, and read an old snapshot." },
  { id: 3, title: "Hudi log files and compaction", minutes: 20, file: "lab3_hudi_mor.py", code: "TX3-LOG-FILES", does: "Upsert into a merge-on-read Hudi table, find the log file and the deltacommit, see the read-optimized view lag, then compact." },
  { id: 4, title: "Copy-on-write vs merge-on-read", minutes: 20, file: "lab4_cow_vs_mor.py", code: "TX4-RIGHT-TYPE", does: "Run the same updates on a copy-on-write and a merge-on-read table, measure what each wrote, and pick the right type for two workloads." },
];

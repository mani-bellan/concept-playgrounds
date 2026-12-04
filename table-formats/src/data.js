// Content for the warm-up, the glossary, the guide, and the incidents. Numbers here are checked in tests/.
// The story: QuickBite, the food-delivery startup from Kafka Kitchen. Its orders now land in the lakehouse,
// and three teams each picked a different table format.

export const warmup = {
  guess: {
    q: "You change one order's status from placed to delivered. What do Delta Lake, Iceberg, and Hudi all have in common?",
    options: ["They edit the Parquet file in place", "They write new files, plus new metadata that says which files make up the table now", "They lock the table and rewrite all of it", "They append the change to a CSV file"],
    answer: 1,
    explain: "Files in object storage are never edited. All three write something new, then commit a new piece of metadata that says which files are the table. What they write, and where, is what differs. Try it below.",
  },
};

// Same idea, three names. [idea, Delta Lake, Iceberg, Hudi, plain English]
export const glossary = [
  ["A version of the table", "Commit (version N)", "Snapshot", "Instant (a completed commit)", "Each successful write creates one. Time travel reads an older one."],
  ["Where versions are recorded", "_delta_log/ JSON files", "metadata.json files", ".hoodie/timeline/", "The format's own metadata, stored next to the data."],
  ["How a reader finds the latest", "Highest-numbered commit, via _last_checkpoint", "The catalog's pointer to metadata.json", "The latest completed instant", "The single source of truth for 'now'."],
  ["The list of data files", "add and remove actions", "Manifest list → manifests", "File groups and file slices", "Which Parquet files make up the table at this version."],
  ["A shortcut for big tables", "Checkpoint (every 10 commits)", "Manifests with partition ranges", "Metadata table", "So readers don't replay or list everything."],
  ["Merge-on-read changes", "Deletion vectors", "Delete files (v3: deletion vectors)", "Log files", "Write a small change file now; merge it when reading."],
  ["Merging small files", "OPTIMIZE", "rewrite_data_files", "Compaction, clustering", "Rewrites many small or change-laden files into fewer big ones."],
  ["Deleting old files", "VACUUM", "expire_snapshots", "Cleaner", "Frees storage. Versions that needed those files can't be read any more."],
  ["Undo", "RESTORE", "rollback_to_snapshot", "Rollback", "Go back to an earlier version."],
  ["Time travel", "VERSION AS OF", "Snapshot id or timestamp", "as.of.instant", "Query the table as it was."],
  ["Row identity", "None", "None (optional identifier fields)", "Record key", "Hudi knows which file holds each key; the others find rows by scanning."],
  ["Schema", "metaData action", "Schemas with field ids", "Schema in commit metadata", "Field ids let Iceberg rename columns without breaking old files."],
  ["Changing partitions", "Rewrite (or liquid clustering)", "Partition evolution", "New table", "Iceberg can change it for new data without rewriting old data."],
  ["Two writers at once", "Next log file must not exist yet", "Atomic swap in the catalog", "Lock provider (optimistic)", "All three detect conflicts at commit time and let one writer win."],
];

export const guide = {
  questions: [
    {
      q: "What does most of the writing look like?",
      options: [
        { label: "Appends: new events, daily loads", points: { delta: 2, iceberg: 2, hudi: 0 }, why: { delta: "Append-heavy tables are the simple case: Delta's log handles them with no tuning.", iceberg: "Append-heavy tables are the simple case, and Iceberg keeps them readable by any engine." } },
        { label: "Frequent upserts and deletes (CDC from databases)", points: { delta: 1, iceberg: 1, hudi: 3 }, why: { hudi: "Hudi was built for upserts: a record key and an index find each row's file group, and merge-on-read log files keep writes small." } },
        { label: "Nightly rewrites of whole partitions", points: { delta: 2, iceberg: 2, hudi: 1 }, why: { delta: "Overwriting partitions is a single atomic commit in Delta.", iceberg: "Overwriting partitions is a single atomic snapshot in Iceberg." } },
      ],
    },
    {
      q: "Which engines read or write the table?",
      options: [
        { label: "Mostly Spark", points: { delta: 3, iceberg: 1, hudi: 1 }, why: { delta: "Delta is Spark-native: no catalog setup, and every feature works out of the box." } },
        { label: "Many: Trino, Flink, Snowflake, BigQuery, Athena, DuckDB…", points: { delta: 1, iceberg: 3, hudi: 0 }, why: { iceberg: "Iceberg has the widest engine support and an open REST catalog spec, so many engines can share one table safely." } },
        { label: "Spark and Flink streaming jobs", points: { delta: 0, iceberg: 2, hudi: 2 }, why: { hudi: "Hudi has Spark and Flink writers with compaction and clustering built in.", iceberg: "Iceberg's Flink sink is a common choice for streaming ingestion." } },
      ],
    },
    {
      q: "Where does it run?",
      options: [
        { label: "Databricks", points: { delta: 3, iceberg: 0, hudi: 0 }, why: { delta: "On Databricks, Delta gets the most: liquid clustering, predictive optimization, and Unity Catalog." } },
        { label: "AWS (EMR, Glue, Athena)", points: { delta: 1, iceberg: 2, hudi: 2 }, why: { iceberg: "AWS analytics services support Iceberg broadly, including S3 Tables.", hudi: "EMR and Glue ship Hudi, and it's a common choice for CDC ingestion on AWS." } },
        { label: "Next to Snowflake or BigQuery", points: { delta: 0, iceberg: 3, hudi: 0 }, why: { iceberg: "Snowflake and BigQuery read and write Iceberg tables, so the warehouse and the lake share one copy." } },
        { label: "Self-managed or on-premises", points: { delta: 1, iceberg: 1, hudi: 1 } },
      ],
    },
    {
      q: "Do pipelines need 'only what changed since 10:00'?",
      options: [
        { label: "Yes, incremental pipelines are core", points: { delta: 1, iceberg: 1, hudi: 2 }, why: { hudi: "Hudi's incremental queries and _hoodie_commit_time column make 'changes since instant X' a first-class query." } },
        { label: "Sometimes", points: { delta: 1, iceberg: 1, hudi: 1 } },
        { label: "No", points: {} },
      ],
    },
    {
      q: "How often will partitioning or the schema change?",
      options: [
        { label: "Often: we're still learning how it's queried", points: { delta: 1, iceberg: 2, hudi: 0 }, why: { iceberg: "Iceberg changes partitioning without rewriting data and tracks columns by id, so renames are safe." } },
        { label: "Rarely", points: {} },
      ],
    },
  ],
  rules: [
    { format: "hudi", title: "Hudi for high-volume upserts and CDC", text: "Record keys, indexes, merge-on-read log files, incremental queries, and built-in compaction and cleaning make frequent updates cheap." },
    { format: "delta", title: "Delta for Spark and Databricks stacks", text: "The simplest design (one log of JSON commits), native in Spark and Databricks, with deletion vectors, Change Data Feed, and liquid clustering." },
    { format: "iceberg", title: "Iceberg for many engines sharing tables", text: "A vendor-neutral spec, an open REST catalog, the broadest engine support, and partition and schema evolution without rewrites." },
  ],
  table: [
    ["Metadata on disk", "<code>_delta_log/</code>: JSON commits, Parquet checkpoints", "<code>metadata/</code>: metadata.json, manifest lists, manifests (Avro)", "<code>.hoodie/</code>: timeline instants, metadata table"],
    ["A commit is", "A new numbered JSON file", "An atomic swap of the catalog's pointer", "A completed instant on the timeline"],
    ["Default for updates", "Copy-on-write; deletion vectors when enabled", "Copy-on-write; merge-on-read when set per table", "Chosen per table: COPY_ON_WRITE or MERGE_ON_READ"],
    ["Merge-on-read stores", "Deletion vectors", "Position or equality delete files (v3: deletion vectors)", "Log files in each file group"],
    ["Row identity", "None", "None (optional identifier fields)", "Record key, with indexes"],
    ["Change partitioning", "Rewrite the table (or use liquid clustering)", "Partition evolution: no rewrite", "Create a new table"],
    ["Rename a column", "Needs column mapping (a protocol upgrade)", "Metadata only: columns have ids", "Needs schema-on-read evolution turned on"],
    ["Maintenance", "OPTIMIZE, VACUUM", "rewrite_data_files, expire_snapshots, remove_orphan_files", "Compaction, clustering, cleaning: can run inline with writes"],
    ["Two writers", "Optimistic: per-file conflict checks", "Optimistic: retry on a failed catalog swap", "Optimistic with a lock provider; non-blocking for MOR in 1.x"],
  ],
  interop: [
    { title: "Delta UniForm", text: "A Delta table can also write Iceberg metadata on every commit, so Iceberg readers see the same table. No data is copied.", link: "Delta UniForm docs", url: "https://docs.delta.io/latest/delta-uniform.html" },
    { title: "Apache XTable", text: "Translates table metadata between Delta, Iceberg, and Hudi in any direction, so one copy of the Parquet files can be read as all three.", link: "xtable.apache.org", url: "https://xtable.apache.org/" },
  ],
};

export const incidents = [
  {
    id: "01",
    chapter: 1,
    sim: "atomic",
    title: "Revenue doubled overnight",
    story: "The nightly job replaces last night's <b>4</b> Parquet files in <code>s3://lake/orders/</code> with 4 new ones. It crashed after writing <b>2</b>. At 06:00 the finance dashboard showed revenue 50% too high.",
    guess: {
      q: "Why did the dashboard count some orders twice?",
      options: ["The job computed wrong totals", "The reader listed the folder and saw old and new files at once: a folder has no commit", "Parquet files were corrupted by the crash", "The dashboard cached yesterday's numbers"],
      answer: 1,
      explain: "A plain folder of files has no way to say 'these files are the table now'. Whatever a reader lists is what it reads, half-finished jobs included. A table format adds that commit.",
    },
    hint: "Try the table format. Its reader doesn't list the folder: it reads the files the last commit names.",
    files: 4,
    rowsPerFile: 25,
    crashAfter: 2,
    win: "The reader saw the last committed version, all 100 orders, exactly once. The crashed job's 2 files are orphans no commit names; rerun the job and it commits a new version in one atomic step.",
    code: `# Same job, as a table: the new files only count once the commit lands
df.write.format("delta").mode("overwrite").save("s3://lake/orders")`,
  },
  {
    id: "02",
    chapter: 2,
    sim: "smallfiles",
    title: "A file a minute",
    story: "A streaming job appends to <code>orders</code> every few minutes. Today's partition already has <b>24</b> tiny files and the dashboards that read it get slower every hour.",
    guess: {
      q: "What makes reading today's partition slow?",
      options: ["The data is too big", "Opening thousands of tiny files costs more than reading the data in them", "Delta can't read data from today", "The JSON log is too long"],
      answer: 1,
      explain: "Each file means a request to object storage and a Parquet footer to read before any rows. Lots of tiny files means lots of overhead for very little data. Engines want files in the hundreds of megabytes.",
    },
    hint: "Delta has a command that bin-packs small files into bigger ones without changing any row.",
    batches: 24,
    win: "OPTIMIZE wrote one file for the partition in a commit with dataChange: false, so streaming readers ignore it. Turn on auto compaction (delta.autoOptimize.autoCompact) or schedule OPTIMIZE so it stays that way; the old small files go when VACUUM runs.",
    code: `spark.sql("OPTIMIZE orders WHERE order_date = '2026-12-04'")
# keep it compact as new files arrive
spark.sql("ALTER TABLE orders SET TBLPROPERTIES ('delta.autoOptimize.autoCompact' = 'true')")`,
  },
  {
    id: "03",
    chapter: 2,
    sim: "vacuum",
    title: "Last Tuesday is gone",
    story: "Auditors want the orders table as it was <b>9</b> days ago, version 3. The query fails: <code>FILE_NOT_EXIST</code>. A weekly job runs <code>VACUUM orders</code>. The audit team says they need up to <b>14</b> days of history.",
    guess: {
      q: "VACUUM ran with the default retention. Why can't you read version 3?",
      options: ["VACUUM deletes the JSON log", "VACUUM deleted data files that only old versions used, once they were older than the 7-day retention", "Time travel only works for 24 hours", "Version 3 was corrupted"],
      answer: 1,
      explain: "Time travel needs the old data files, not just the log. VACUUM deletes files that the current version doesn't use and that were removed longer ago than delta.deletedFileRetentionDuration, 7 days by default. Version 3's files went with them.",
    },
    hint: "Set the retention to cover the oldest version anyone needs, then run VACUUM again on a fresh copy of the history.",
    today: 14,
    // Days on which each version was written. Version 3's files were replaced by version 4 on day 6.
    versionDays: [0, 2, 4, 5, 6, 9, 12],
    need: 3,
    win: "With 30 days of retention, VACUUM kept every file a version from the last 30 days needs. Set both settings, because time travel also needs the log: delta.logRetentionDuration (30 days by default) and delta.deletedFileRetentionDuration.",
    code: `spark.sql("""ALTER TABLE orders SET TBLPROPERTIES (
  'delta.deletedFileRetentionDuration' = 'interval 30 days',
  'delta.logRetentionDuration'         = 'interval 30 days')""")
spark.sql("VACUUM orders")   # now keeps 30 days of files`,
  },
  {
    id: "04",
    chapter: 2,
    sim: "conflict",
    title: "Two writers, one version number",
    story: "Two jobs MERGE into <code>orders</code> at the same moment. Job A fixes <b>Dec 1</b> orders. Job B loads late <b>Dec 2</b> orders. Both start from version 7. A commits version 8. B fails with <code>ConcurrentAppendException</code>.",
    guess: {
      q: "Delta has no lock server. How does it stop both jobs from writing version 8?",
      options: ["It doesn't: the last writer silently wins", "Writing 00…08.json only succeeds if that file doesn't exist yet. The loser checks for conflicts and, if there are none, commits as version 9", "It locks the table in a database", "Spark queues the two jobs"],
      answer: 1,
      explain: "Every commit is 'create the next numbered file, but only if it doesn't exist'. The loser then compares what it read with what the winner changed. Only a real overlap is an error.",
    },
    hint: "B's MERGE only says ON t.order_id = s.order_id, so Delta has to assume B read every partition, including the one A just changed. Tell Delta which partition B touches.",
    win: "B only reads Dec 2, A only changed Dec 1. No overlap, so B retried automatically and committed version 9. If both jobs truly touch the same partition, run them one after the other instead.",
    code: `MERGE INTO orders t
USING late_orders s
ON t.order_id = s.order_id
   AND t.order_date = '2026-12-02'   -- B only reads this partition
WHEN MATCHED THEN UPDATE SET *
WHEN NOT MATCHED THEN INSERT *`,
  },
  {
    id: "05",
    chapter: 3,
    sim: "evolve",
    title: "Day partitions were a mistake",
    story: "The Iceberg table <code>orders</code> is partitioned by day: three years of tiny daily folders. Queries all filter by month. Someone proposes copying the whole table into a new month-partitioned table over the weekend.",
    guess: {
      q: "In Iceberg, what happens to the old daily files if you switch the table to monthly partitions?",
      options: ["They are rewritten into monthly folders", "Nothing: they keep their old spec, and only new data is written by month", "They become unreadable", "Iceberg refuses until the table is empty"],
      answer: 1,
      explain: "Partition evolution adds a new partition spec. Every data file remembers the spec it was written with, so old files stay as they are and queries plan each spec separately. No rewrite needed.",
    },
    hint: "Iceberg can change the partition spec in place. Compare how many rows each plan writes.",
    win: "One metadata.json with a new partition spec, zero rows rewritten. New orders land in order_date_month=2026-12/, old ones stay in daily folders, and a filter on order_date still prunes both. Delta and Hudi would have rewritten every row.",
    code: `ALTER TABLE shop.orders REPLACE PARTITION FIELD order_date WITH month(order_date)`,
  },
  {
    id: "06",
    chapter: 3,
    sim: "rename",
    title: "Where did November's revenue go?",
    story: "To match the new API, a teammate renamed the column <code>amount</code> to <code>total</code> in the Hive table over the orders Parquet files. Since then, every order written before the rename shows <code>total = null</code>.",
    guess: {
      q: "Why do old rows show null?",
      options: ["The rename deleted the old values", "Old Parquet files still call the column amount, and the reader matches columns by name", "Parquet can't store decimals", "The dashboard cache is stale"],
      answer: 1,
      explain: "A Hive table maps columns to Parquet files by name. After the rename it asks old files for total, which they don't have, so it returns null. The data is still there under the old name.",
    },
    hint: "You need a table that knows the column by something that doesn't change when its name does.",
    rows: [
      { id: "o-1001", amount: 180, file: "old" },
      { id: "o-1002", amount: 240, file: "old" },
      { id: "o-1003", amount: 90, file: "old" },
      { id: "o-1004", amount: 260, file: "new" },
      { id: "o-1005", amount: 150, file: "new" },
    ],
    win: "Iceberg gives every column an id; the files store the id, so after a rename the reader still finds amount's values for total. Delta can do the same with column mapping, but turning it on upgrades the table protocol, and readers that don't support it can no longer read the table.",
    code: `ALTER TABLE shop.orders RENAME COLUMN amount TO total   -- Iceberg: metadata only
-- Delta needs column mapping first:
-- ALTER TABLE orders SET TBLPROPERTIES ('delta.columnMapping.mode' = 'name')`,
  },
  {
    id: "07",
    chapter: 4,
    sim: "compaction",
    title: "Slower every hour",
    story: "A Hudi merge-on-read table takes a CDC batch every hour from a Flink job. To keep its checkpoints fast, someone set <code>compaction.async.enabled</code> to <code>false</code> and planned a separate compaction job. Nobody deployed it. By evening, snapshot queries crawl, and the read-optimized view the BI tool uses is hours out of date.",
    guess: {
      q: "Why does every snapshot query get slower through the day?",
      options: ["The base files grow", "Each batch adds a log file to the file groups it touches, and nothing merges them, so every query merges more files", "Hudi's index gets corrupted", "There are too many partitions"],
      answer: 1,
      explain: "Merge-on-read makes writes cheap by putting changes in log files. Someone has to pay later: until compaction folds the logs into new base files, every snapshot query reads them all, and read-optimized queries skip them and miss the changes.",
    },
    hint: "Hudi's writers compact every 5 deltacommits by default (Spark inline, Flink asynchronously). Try that rather than never, or after every single one.",
    hours: 12,
    options: [
      { id: "off", label: "Off (async off, no compaction job)", every: 0 },
      { id: "every1", label: "After every deltacommit", every: 1 },
      { id: "every5", label: "Every 5 deltacommits (the default)", every: 5 },
    ],
    goal: "every5",
    win: "Compacting every 5 deltacommits keeps snapshot queries to a handful of files per file group and the read-optimized view at most a few batches behind, while writing far less than compacting every time (which turns merge-on-read back into copy-on-write). Spark writers do this inline by default; with Flink, leave async compaction on or actually run the offline job.",
    code: `-- Flink SQL: let the writer schedule and run compaction itself (these are the defaults)
CREATE TABLE orders (...) WITH (
  'connector' = 'hudi',
  'table.type' = 'MERGE_ON_READ',
  'compaction.async.enabled' = 'true',
  'compaction.delta_commits' = '5'
);

# Spark writers compact inline every 5 deltacommits unless async compaction is on:
#   hoodie.compact.inline.max.delta.commits = 5`,
  },
  {
    id: "08",
    chapter: 5,
    sim: "tabletype",
    title: "Right format, wrong table type",
    story: "Two Hudi tables, both created copy-on-write. <code>orders_cdc</code> takes a CDC batch every <b>5</b> minutes and is read once an hour. <code>daily_sales</code> is rebuilt nightly and read by dashboards <b>2,000</b> times a day. The CDC job can't keep up.",
    guess: {
      q: "Which workload suits merge-on-read?",
      options: ["Read-heavy dashboards on a table rebuilt nightly", "Frequent small updates that are read less often", "Append-only event logs", "Tables nobody reads"],
      answer: 1,
      explain: "Merge-on-read moves cost from writers to readers. That pays off when writes are frequent and small and reads are fewer. Copy-on-write is the opposite: pay once when writing, read fast all day.",
    },
    hint: "Pick the type that does the expensive work on the side that happens less often.",
    tables: [
      { id: "cdc", name: "orders_cdc", writes: 288, reads: 24, update: true },
      { id: "sales", name: "daily_sales", writes: 1, reads: 2000, update: false },
    ],
    start: { cdc: "cow", sales: "cow" },
    answerKey: { cdc: "mor", sales: "cow" },
    win: "orders_cdc writes small log files 288 times a day and compacts now and then; daily_sales pays its one rewrite at night and every dashboard read opens plain base files.",
    code: `# orders_cdc
"hoodie.datasource.write.table.type": "MERGE_ON_READ"
# daily_sales
"hoodie.datasource.write.table.type": "COPY_ON_WRITE"`,
  },
];

// Course chapters. Each pairs a short lesson with things to try in the browser and a lab on your machine.
// read: the primary source to go deeper: [title, url, publisher, minutes].

const SRC = {
  delta: ["Delta transaction log protocol", "https://github.com/delta-io/delta/blob/master/PROTOCOL.md"],
  deltaDocs: ["Delta Lake documentation", "https://docs.delta.io/latest/index.html"],
  iceberg: ["Apache Iceberg table spec", "https://iceberg.apache.org/spec/"],
  hudi: ["Apache Hudi: timeline", "https://hudi.apache.org/docs/timeline"],
  hudiTypes: ["Apache Hudi: table types", "https://hudi.apache.org/docs/table_types"],
};

export const chapters = [
  {
    title: "Why table formats exist",
    minutes: 6,
    warmup: true,
    playground: true,
    incidents: ["01"],
    lab: 0,
    read: ["Delta Lake: ACID table storage over cloud object stores (VLDB 2020)", "https://www.vldb.org/pvldb/vol13/p3411-armbrust.pdf", "Databricks", 25],
    lesson: "A data lake starts as folders of Parquet files. That's cheap and open, but a folder can't answer simple questions: which files are the table right now? What did it look like yesterday? What happens if a job dies halfway through writing? Parquet files can't be edited either, so updating one row means rewriting a file, and two jobs doing that at once can lose each other's work. A table format adds a small amount of metadata next to the files that answers all of this. Each write adds new files, then makes one atomic commit that says which files make up the table. Readers trust the commit, not the folder listing.",
    everyday: "A recipe binder where pages are never erased. To change a recipe you write a new page, then update the index at the front. Anyone cooking follows the index, so they never see half a recipe, and old pages are still there if you want last month's version.",
    data: "Without a format, a nightly overwrite that crashes leaves the folder half old, half new, and dashboards double-count. With Delta, Iceberg, or Hudi, the new files only count once the commit lands. You also get time travel (<code>VERSION AS OF 3</code>), <code>MERGE</code> and <code>DELETE</code> on a lake, and schema changes without rewriting files.",
    takeaway: "Data files are immutable. A table format is metadata that says which files are the table at each version, committed atomically.",
    quiz: [
      { q: "A job overwriting a plain Parquet folder crashes halfway. What does a reader see?", options: ["The old data, safely", "Whatever files are there: a mix of old and new", "An error until the job is fixed", "The new data"], answer: 1 },
      { q: "What does a table format add on top of Parquet files?", options: ["A new file format for the data", "Metadata recording which files make up each version of the table", "A database server", "Compression"], answer: 1 },
    ],
    sources: [SRC.delta, SRC.iceberg, SRC.hudi],
  },
  {
    title: "Delta Lake: the transaction log",
    minutes: 8,
    playground: true,
    incidents: ["02", "03", "04"],
    lab: 1,
    read: ["Delta transaction log protocol", "https://github.com/delta-io/delta/blob/master/PROTOCOL.md", "delta-io on GitHub", 30],
    lesson: "A Delta table is a folder of Parquet files plus <code>_delta_log/</code>. Every commit is a JSON file named with its version number, <code>00000000000000000000.json</code> and up, holding actions: <code>add</code> a file, <code>remove</code> a file, change <code>metaData</code> (the schema), or the <code>protocol</code> version. Replay the actions and you have the table. Every 10 commits Delta writes a Parquet checkpoint of the whole state so readers can skip the replay. Updating a row rewrites the file it lives in (copy-on-write), unless deletion vectors are on: then Delta marks the old row deleted in a small <code>.bin</code> file and writes the new row in a new file. Removed files stay on disk for time travel until <code>VACUUM</code> deletes them.",
    everyday: "A bank statement for files. Each line says 'file added' or 'file removed'. Your balance (the table) is the sum of the lines, and a monthly summary (the checkpoint) saves adding up from the very first line.",
    data: "Open <code>_delta_log/00000000000000000001.json</code> after an <code>UPDATE</code> and you'll see one <code>remove</code> for the old file and one <code>add</code> for the new one, with min and max stats that let queries skip files. Two writers race to create the next number; the loser checks whether the winner touched what it read, and retries if not.",
    takeaway: "The log is the table. Commits add and remove whole files; VACUUM is what actually deletes them.",
    quiz: [
      { q: "You ran UPDATE on one row of a copy-on-write Delta table. What appears in the new commit?", options: ["An edit to the Parquet file", "A remove for the old file and an add for a rewritten file", "Only the changed row", "Nothing until VACUUM"], answer: 1 },
      { q: "Why does Delta write a checkpoint every 10 commits?", options: ["To delete old files", "So readers load the state from one Parquet file instead of replaying every JSON commit", "To compress the data", "To lock the table"], answer: 1 },
    ],
    sources: [SRC.delta, SRC.deltaDocs, ["Delta Lake: deletion vectors", "https://docs.delta.io/latest/delta-deletion-vectors.html"]],
  },
  {
    title: "Apache Iceberg: the metadata tree",
    minutes: 8,
    playground: true,
    query: true,
    incidents: ["05", "06"],
    lab: 2,
    read: ["Apache Iceberg table spec", "https://iceberg.apache.org/spec/", "Apache Iceberg", 30],
    lesson: "Iceberg starts at a catalog (REST, Glue, Hive, JDBC…) that stores one thing per table: a pointer to the current <code>metadata.json</code>. That file lists the schemas, the partition specs, and every snapshot. Each snapshot points to a manifest list (Avro), which points to manifests (Avro), which list data files with their partition values and column stats. A commit writes new files bottom-up, then swaps the catalog pointer atomically. The tree lets a query skip whole manifests by partition range before opening a single data file. Columns have ids and data files remember their partition spec, so renames and partition changes are metadata-only.",
    everyday: "A library: the catalog card says which shelf map is current, the map lists the sections, each section's index lists the books. A new edition of the map doesn't move any books.",
    data: "Switch from daily to monthly partitions with <code>ALTER TABLE … REPLACE PARTITION FIELD</code>: old files keep spec 0, new ones use spec 1, nothing is rewritten. Many engines (Spark, Trino, Flink, Snowflake, DuckDB) can share one table because they all follow the same spec and catalog.",
    takeaway: "Catalog → metadata.json → manifest list → manifests → data files. A commit is one atomic pointer swap.",
    quiz: [
      { q: "What does the catalog store for an Iceberg table?", options: ["All the data files", "A pointer to the current metadata.json", "The manifests", "A copy of the schema only"], answer: 1 },
      { q: "You change an Iceberg table from daily to monthly partitions. What happens to existing files?", options: ["They are rewritten", "Nothing: they keep their old partition spec", "They're deleted", "They move to a new folder"], answer: 1 },
    ],
    sources: [SRC.iceberg, ["Iceberg: partition evolution", "https://iceberg.apache.org/docs/latest/evolution/"]],
  },
  {
    title: "Apache Hudi: the timeline and file groups",
    minutes: 8,
    playground: true,
    puzzle: true,
    incidents: ["07"],
    lab: 3,
    read: ["Apache Hudi: timeline", "https://hudi.apache.org/docs/timeline", "Apache Hudi", 15],
    lesson: "Hudi records every action on a timeline in <code>.hoodie/timeline/</code>: each instant goes from <code>.requested</code> to <code>.inflight</code> to completed, named <code>&lt;requested time&gt;_&lt;completed time&gt;.&lt;action&gt;</code>, such as <code>.commit</code>, <code>.deltacommit</code>, <code>.clean</code>, or <code>.rollback</code>. Every record has a key, and an index maps each key to a file group: a fileId with one or more file slices. A slice is a base Parquet file named <code>&lt;fileId&gt;_&lt;writeToken&gt;_&lt;instant&gt;.parquet</code>, plus, in merge-on-read tables, log files of later changes. Compaction folds logs into a new base file; the cleaner deletes old slices.",
    everyday: "A ledger with a row per customer account. Each account has a folder (file group); the latest statement is the base file, and sticky notes of today's changes are the log files. Once a week someone rewrites the statement with the notes folded in.",
    data: "A CDC feed of updates is Hudi's home turf: the index finds the file group for each changed key, merge-on-read appends a small log file, and incremental queries return just the records with <code>_hoodie_commit_time</code> after your last run. Remember to schedule compaction and cleaning.",
    takeaway: "Timeline of instants + file groups keyed by record. Base file + log files = a file slice.",
    quiz: [
      { q: "In a merge-on-read Hudi table, what does an update to one record write?", options: ["A new base file", "A log file in that record's file group", "A new partition", "Nothing until compaction"], answer: 1 },
      { q: "What do the two timestamps in 20261204090008700_20261204090010500.deltacommit mean?", options: ["Start and end of the partition", "When the action was requested and when it completed", "Two different tables", "The file sizes"], answer: 1 },
    ],
    sources: [SRC.hudi, SRC.hudiTypes, ["Apache Hudi: compaction", "https://hudi.apache.org/docs/compaction"]],
  },
  {
    title: "Copy-on-write vs merge-on-read, and choosing a format",
    minutes: 7,
    compare: true,
    incidents: ["08"],
    lab: 4,
    read: ["Apache Hudi: table types", "https://hudi.apache.org/docs/table_types", "Apache Hudi", 10],
    lesson: "Every format must decide who pays for a change. Copy-on-write pays at write time: rewrite the files holding changed rows, so reads stay simple. Merge-on-read pays at read time: write a small change file (a deletion vector, a delete file, or a log file) and merge it in every read until compaction cleans up. Delta and Iceberg choose per operation through table properties; Hudi chooses per table. Picking a format is the same kind of trade: Hudi for upsert-heavy and CDC tables, Delta for Spark and Databricks stacks, Iceberg for many engines sharing tables. And with Delta UniForm or Apache XTable, one copy of the data can be read as more than one format.",
    everyday: "Fixing a typo in a printed report: reprint the page now (copy-on-write), or staple a correction slip to it and let every reader apply it (merge-on-read) until the next reprint.",
    data: "A table taking CDC every 5 minutes and read hourly wants merge-on-read with compaction every few commits. A table rebuilt nightly and read by hundreds of dashboards wants copy-on-write. Try both in the sandbox and watch files rewritten, files a reader opens, and storage.",
    takeaway: "Copy-on-write: expensive writes, cheap reads. Merge-on-read: cheap writes, reads pay until compaction.",
    quiz: [
      { q: "Which is cheaper to write: one update on copy-on-write or on merge-on-read?", options: ["Copy-on-write", "Merge-on-read", "They're the same", "It depends on the partition count only"], answer: 1 },
      { q: "Your engines are Trino, Flink, and Snowflake, all sharing tables. Which format fits best?", options: ["Hudi", "Delta Lake", "Iceberg", "Plain Parquet"], answer: 2 },
    ],
    sources: [SRC.hudiTypes, ["Iceberg: write properties (write.delete.mode, …)", "https://iceberg.apache.org/docs/latest/configuration/"], ["Delta UniForm", "https://docs.delta.io/latest/delta-uniform.html"]],
  },
];

export const QUIZ_COUNT = chapters.reduce((n, c) => n + c.quiz.length, 0);

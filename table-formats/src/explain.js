// What's inside a file, with plain-English notes. Used by the playground's file viewer.
// Returns { title, kind, blocks: [{ label, code?, rows?, note }] }.
import { json } from "./formats.js";

const short = (p) => p.split("/").pop();
const rowsTable = (rows, cols, gone = new Set()) => ({ cols: ["#", ...cols], data: rows.map((r, i) => ({ cells: [i, ...cols.map((c) => r[c] ?? "null")], gone: gone.has(i) })) });

export function explain(t, path) {
  if (t.format === "iceberg" && path === "catalog") return icebergCatalog(t);
  const f = t.reg.get(path);
  if (!f) return { title: path, blocks: [{ note: "This file is no longer on disk." }] };
  const onDisk = t.disk.has(path);
  const out = EXPLAIN[t.format](t, f);
  if (!onDisk) out.blocks.unshift({ note: "<b>Deleted from disk.</b> Shown as it was." });
  return { title: short(path), path, ...out };
}

const EXPLAIN = {
  delta(t, f) {
    if (f.kind === "commit") {
      const c = t.log[f.version];
      const blocks = c.actions.map((a) => {
        const [type, body] = Object.entries(a)[0];
        return { label: type, code: json(a), note: deltaNote(type, body, t) };
      });
      return { kind: `Commit ${f.version} · one JSON action per line`, blocks: [{ note: `Version <b>${f.version}</b> of the table exists because this file exists. Writers create it only if no file has this number yet; if another writer got there first, they retry with the next number.` }, ...blocks] };
    }
    if (f.kind === "checkpoint")
      return { kind: "Checkpoint · Parquet", blocks: [{ note: `The whole table state at version ${f.version}, so readers don't have to replay every JSON commit since version 0. Delta writes one every 10 commits (delta.checkpointInterval).` }, { label: "Rows in this Parquet file", rows: { cols: ["action", "count"], data: [{ cells: ["protocol", 1] }, { cells: ["metaData", 1] }, { cells: ["add", f.adds.length] }, { cells: ["remove (tombstones kept for VACUUM)", f.tombstones] }] } }, { label: "add", code: f.adds.join("\n"), note: "The data files that make up the table at this version." }] };
    if (f.kind === "lastCheckpoint") return { kind: "Pointer to the latest checkpoint", blocks: [{ code: json({ ...t.lastCheckpoint, checkpointSchema: "{…}" }), note: "Readers start here: read the checkpoint it names, then only the JSON commits after it." }] };
    if (f.kind === "crc") {
      const live = [...t.snapshot(f.version).values()];
      return { kind: "Version checksum", blocks: [{ code: json({ tableSizeBytes: live.reduce((n, a) => n + a.size, 0), numFiles: live.length, numMetadata: 1, numProtocol: 1, protocol: t.protocol().protocol, "metadata": "{…}", fileSizeHistogram: "{…}" }, 1), note: "Optional. A summary of the table after this commit so readers and writers can double-check their state. Safe to ignore when learning." }] };
    }
    if (f.kind === "vacuumInfo") return { kind: "VACUUM bookkeeping", blocks: [{ code: "{}", note: "Written by VACUUM so the next run can skip work. Housekeeping only." }] };
    if (f.kind === "dv")
      return { kind: "Deletion vector file · binary", blocks: [{ note: "A compact bitmap (RoaringBitmap) of row positions to skip. The data file itself is never edited." }, ...f.vectors.map((v) => ({ label: `offset ${v.offset}`, code: `data file: ${v.file}\ndeleted row positions: [${v.positions.join(", ")}]`, note: "Readers load this, then skip those rows while scanning the Parquet file." }))] };
    // data file
    const live = [...t.snapshot().values()].find((a) => a.path === f.path);
    const gone = live ? t.dvPositions(live.deletionVector)?.positions ?? new Set() : new Set();
    return { kind: "Data file · Parquet", blocks: [{ label: `${f.rows.length} rows`, rows: rowsTable(f.rows, Object.keys(f.rows[0])), note: live ? (gone.size ? `Rows struck through are marked deleted by a deletion vector. Parquet files are immutable: Delta never edits one, it adds a new file or a deletion vector.` : "Plain Parquet. Delta never edits it: changes add new files and remove old ones in the log.") : "Not part of the current version: a later commit removed it. It stays on disk so time travel works, until VACUUM deletes it." }] };
  },

  iceberg(t, f) {
    if (f.kind === "metadata") {
      const m = t.metas.find((x) => x.path === f.path);
      const d = m.doc;
      return {
        kind: "Table metadata · JSON",
        blocks: [
          { note: f.path === t.pointer ? "The current metadata file: the catalog points here. Every commit writes a whole new one; none is ever edited." : "An older metadata file. The catalog no longer points here, but it's listed in the newer file's metadata-log." },
          { label: "current-snapshot-id", code: json({ "current-snapshot-id": d["current-snapshot-id"] ?? null, refs: d.refs }, 1), note: d["current-snapshot-id"] ? "Which snapshot readers see. Rolling back just changes this number." : "No snapshot yet: the table was created but has no data." },
          { label: "snapshots", code: json(d.snapshots, 1), note: `${d.snapshots.length} snapshot${d.snapshots.length === 1 ? "" : "s"}, each one a complete version of the table with its own manifest list. Time travel picks one of these.` },
          { label: "schemas and partition-specs", code: json({ "current-schema-id": d["current-schema-id"], schemas: d.schemas, "default-spec-id": d["default-spec-id"], "partition-specs": d["partition-specs"] }, 1), note: "Every schema and partition spec the table has ever had. Columns have ids, so a rename is just a new name for the same id. Old data files keep the spec they were written with." },
          { label: "everything else", code: json({ ...d, snapshots: "[…]", schemas: "[…]", "partition-specs": "[…]" }, 1), note: "metadata-log lists earlier metadata files; snapshot-log lists which snapshot was current when." },
        ],
      };
    }
    if (f.kind === "manifestList") {
      const s = t.snaps.find((x) => x.manifestList === f.path);
      const rows = s.manifests.map((mp) => {
        const m = t.manifests.get(mp);
        const c = (st) => m.entries.filter((e) => e.status === st).length;
        const parts = m.entries.filter((e) => e.status !== 2).map((e) => t.reg.get(e.path).part).sort();
        return { cells: [short(mp), m.content ? "deletes" : "data", `…${m.addedSnapshot.slice(-4)}`, c(1), c(0), c(2), parts.length ? `${parts[0]} … ${parts.at(-1)}` : "–"] };
      });
      return { kind: "Manifest list · Avro", blocks: [{ note: `Snapshot …${s.id.slice(-4)} (${s.operation}). One row per manifest. The partition range lets a query skip whole manifests without opening them.` }, { rows: { cols: ["manifest", "content", "added by", "added", "existing", "deleted", "partitions"], data: rows } }] };
    }
    if (f.kind === "manifest") {
      const m = t.manifests.get(f.path);
      const ST = ["EXISTING", "ADDED", "DELETED"];
      const rows = m.entries.map((e) => {
        const df = t.reg.get(e.path);
        const ids = df.rows ? df.rows.map((r) => r.order_id).sort() : [];
        return { cells: [ST[e.status], df.content ? "position deletes" : "data", short(e.path), df.part, df.rows ? df.rows.length : df.deletes.length, ids.length ? `${ids[0]} … ${ids.at(-1)}` : "–"], gone: e.status === 2 };
      });
      return { kind: `Manifest · Avro · ${m.content ? "delete files" : "data files"} · spec ${m.spec}`, blocks: [{ note: "One row per file, with its partition and column bounds, so readers skip files that can't match. Status ADDED means this snapshot added it, EXISTING means it was already there, DELETED means this snapshot removed it." }, { rows: { cols: ["status", "content", "file", "partition", "records", "order_id range"], data: rows } }] };
    }
    if (f.kind === "deletes")
      return { kind: "Position delete file · Parquet", blocks: [{ label: `${f.deletes.length} deleted position${f.deletes.length > 1 ? "s" : ""}`, rows: { cols: ["file_path", "pos"], data: f.deletes.map((d) => ({ cells: [short(d.file), d.pos] })) }, note: "Merge-on-read: instead of rewriting the data file, Iceberg records which rows are gone. Readers skip them. (Format v3 stores these as deletion vectors in a Puffin file instead.)" }] };
    const live = t.liveEntries();
    const gone = new Set(live.filter((d) => d.content === 1 && d.seq >= f.seq).flatMap((d) => d.deletes.filter((x) => x.file === f.path).map((x) => x.pos)));
    return { kind: `Data file · Parquet · spec ${f.spec}`, blocks: [{ label: `${f.rows.length} rows`, rows: rowsTable(f.rows, Object.keys(f.rows[0]), gone), note: live.includes(f) ? (gone.size ? "Struck-through rows are deleted by a position delete file." : "Plain Parquet. Iceberg never edits it.") : "Not in the current snapshot. Kept for older snapshots until they expire." }] };
  },

  hudi(t, f) {
    if (f.kind === "props") return { kind: "Table config", blocks: [{ code: t.properties(), note: "The table's fixed settings: its type (copy-on-write or merge-on-read), the record key that identifies a row, and the partition field. Changing the partition field means a new table." }] };
    if (f.kind === "mdt") return { kind: "Metadata table · a Hudi table of its own", blocks: [{ code: "files/          every file in every partition\ncolumn_stats/   min, max, nulls per column per file\npartition_stats/ the same per partition", note: "Readers list files from here instead of listing folders in cloud storage, which is slow. It is itself a merge-on-read Hudi table, updated with every commit." }] };
    if (f.kind === "requested" || f.kind === "inflight") return { kind: `Instant state: ${f.kind}`, blocks: [{ note: f.kind === "requested" ? "Step 1 of every action: the plan is recorded. If a writer crashes now, nothing has been written yet." : "Step 2: the action is running and writing files. If a writer crashes here, the next writer rolls back what it left behind." }] };
    if (f.kind === "house") {
      if (f.path.endsWith(".hoodie_partition_metadata")) return { kind: "Partition marker", blocks: [{ code: `#partition metadata\ncommitTime=${t.timeline[0]?.t ?? ""}\npartitionDepth=1`, note: "Marks the folder as a Hudi partition and records how deep it sits under the table." }] };
      return { kind: "Index definitions", blocks: [{ code: '{ "indexDefinitions": { "column_stats": { "indexType": "column_stats", "sourceFields": ["order_id", "customer", …] } } }', note: "Which indexes the metadata table keeps." }] };
    }
    if (f.kind === "instant") {
      const i = f.instant;
      const what = { commit: i.requestedAs === "compaction" ? "A compaction, completed as a commit" : "A commit (copy-on-write write, or a finished compaction)", deltacommit: "A deltacommit: a merge-on-read write", replacecommit: "A replacecommit: file groups swapped for new ones (clustering)", clean: "A clean: old file slices deleted", rollback: "A rollback: a failed or unwanted commit undone" }[i.action];
      return { kind: `Completed instant · Avro, shown decoded`, blocks: [{ note: `${what}. Requested at <b class="num">${i.t}</b>, completed at <b class="num">${i.c}</b>; both times are in the name. Readers only trust completed instants.` }, { label: i.action === "clean" ? "HoodieCleanMetadata" : i.action === "rollback" ? "HoodieRollbackMetadata" : "HoodieCommitMetadata", code: json(i.meta, 1), note: i.meta.partitionToWriteStats ? "partitionToWriteStats lists every file this instant wrote, per partition, with its fileId and the previous commit of that file group." : "" }] };
    }
    if (f.kind === "log")
      return { kind: "Log file · Avro blocks", blocks: [{ note: `Belongs to file group <span class="num">${f.fileId}</span>. Written by deltacommit ${f.instant}. Holds only the change; readers merge it over the base file.` }, ...(f.records.upserts.length ? [{ label: "data block (updated records)", rows: rowsTable(f.records.upserts, Object.keys(f.records.upserts[0])) }] : []), ...(f.records.deletes.length ? [{ label: "delete block (record keys)", code: f.records.deletes.join("\n") }] : [])] };
    const live = t.scanFiles().includes(f.path);
    return { kind: "Base file · Parquet", blocks: [{ note: `File group <span class="num">${f.fileId}</span>, file slice ${f.instant}. The name is &lt;fileId&gt;_&lt;writeToken&gt;_&lt;instant&gt;.parquet. ${live ? "" : "An older slice: kept until the cleaner runs."}` }, { label: `${f.rows.length} records`, rows: rowsTable(f.rows, Object.keys(f.rows[0])), note: "The _hoodie_ columns are added by Hudi to every record: commit time, record key, partition, and file name. They power incremental queries (\"what changed since instant X?\")." }] };
  },
};

function deltaNote(type, body, t) {
  if (type === "commitInfo") return `Who, what, when: <b>${body.operation}</b>${body.readVersion != null ? `, based on version ${body.readVersion}` : ""}. Informational; readers ignore it.`;
  if (type === "metaData") return `The schema (${JSON.parse(body.schemaString).fields.map((x) => x.name).join(", ")}) and partition column (${body.partitionColumns.join(", ")}). A new metaData action replaces the old one.`;
  if (type === "protocol") return body.minReaderVersion >= 3 ? "Readers must support table features, including deletionVectors, or refuse to read. Older engines fail here." : "The oldest reader and writer versions that can handle this table.";
  if (type === "add") return `<b>${short(body.path)}</b> is now part of the table.${body.deletionVector ? ` Its deletion vector hides ${body.deletionVector.cardinality} row${body.deletionVector.cardinality > 1 ? "s" : ""}.` : ""}${body.dataChange === false ? " dataChange: false means the rows didn't change (compaction)." : " The stats (min, max, null counts) let readers skip it."}`;
  if (type === "remove") return `<b>${short(body.path)}</b>${body.deletionVector ? " (with its old deletion vector)" : ""} is no longer part of the table. The file stays on disk for time travel until VACUUM.`;
  return "";
}

function icebergCatalog(t) {
  const prev = t.metas.at(-2);
  return { title: "catalog: shop.orders", kind: "Catalog entry (REST, Glue, Hive, JDBC…)", blocks: [{ code: json({ table: "shop.orders", metadata_location: `s3://lake/shop/orders/${t.pointer}`, ...(prev ? { previous_metadata_location: `s3://lake/shop/orders/${prev.path}` } : {}) }, 1), note: "All the catalog stores is a pointer to the current metadata.json. A commit is one atomic swap of this pointer: if another writer swapped it first, the commit retries on top of theirs." }] };
}

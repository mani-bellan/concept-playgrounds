// The simulator: one small orders table, written by Delta Lake, Apache Iceberg, and Apache Hudi.
// Each class keeps the files a real writer leaves on disk and the metadata that says which of them
// make up the table. The rows you see are always read back from those files, never kept on the side,
// so if a format's bookkeeping were wrong, the tests in tests/ would catch it.
//
// File names and metadata follow what the real libraries wrote in December 2026
// (delta-spark 4.3.1, Iceberg 1.12 on Spark and pyiceberg 0.12, Hudi 1.2.1, all on Spark 4.1).
// See README.md for what is simplified.

export const FORMATS = ["delta", "iceberg", "hudi"];
export const NAMES = { delta: "Delta Lake", iceberg: "Apache Iceberg", hudi: "Apache Hudi" };
export const COLS = ["order_id", "customer", "amount", "status", "order_date"];
export const TYPES = { order_id: "string", customer: "string", amount: "double", status: "string", order_date: "string", tip: "double", order_month: "string", city: "string", item: "string", restaurant: "string" };
export const SEED_ROWS = [
  { order_id: "o-1001", customer: "ana", amount: 180, status: "placed", order_date: "2026-12-01" },
  { order_id: "o-1002", customer: "ravi", amount: 240, status: "placed", order_date: "2026-12-01" },
  { order_id: "o-1003", customer: "mei", amount: 90, status: "placed", order_date: "2026-12-01" },
  { order_id: "o-1004", customer: "omar", amount: 260, status: "placed", order_date: "2026-12-02" },
  { order_id: "o-1005", customer: "lena", amount: 150, status: "placed", order_date: "2026-12-02" },
  { order_id: "o-1006", customer: "joao", amount: 180, status: "placed", order_date: "2026-12-02" },
];
// 2026-12-04 09:00:00 UTC. A fake clock keeps every run identical.
const T0 = Date.UTC(2026, 11, 4, 9, 0, 0);

/* Deterministic ids, so everyone sees the same file names. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
class Ids {
  constructor(seed) {
    this.r = rng(seed);
  }
  hex(n) {
    let s = "";
    for (let i = 0; i < n; i++) s += Math.floor(this.r() * 16).toString(16);
    return s;
  }
  uuid() {
    const h = this.hex(32).split("");
    h[12] = "4";
    h[16] = "89ab"[Math.floor(this.r() * 4)];
    const s = h.join("");
    return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
  }
  // Iceberg snapshot ids are random positive 64-bit numbers. Kept as strings: too big for a JS number.
  snapshotId() {
    let s = String(1 + Math.floor(this.r() * 8));
    for (let i = 0; i < 18; i++) s += Math.floor(this.r() * 10);
    return s;
  }
}

// Z85, the encoding Delta uses to put a deletion vector file's UUID in the log ("pathOrInlineDv").
const Z85 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?&<>()[]{}@%$#";
export function z85uuid(uuid) {
  const hex = uuid.replace(/-/g, "");
  let out = "";
  for (let i = 0; i < 32; i += 8) {
    let v = parseInt(hex.slice(i, i + 8), 16);
    let chunk = "";
    for (let j = 0; j < 5; j++) {
      chunk = Z85[v % 85] + chunk;
      v = Math.floor(v / 85);
    }
    out += chunk;
  }
  return out;
}

const pad = (n, w) => String(n).padStart(w, "0");
// Big numbers are kept as "#123" strings and printed as bare JSON numbers.
export const json = (v, indent) => JSON.stringify(v, null, indent).replace(/"#(\d+)"/g, "$1");
const groupBy = (xs, f) => xs.reduce((m, x) => (m.get(f(x)) || m.set(f(x), []).get(f(x))).push(x) && m, new Map());
const iso = (ms) => new Date(ms).toISOString();

/* What every format shares: the logical table, a disk, a clock, and the change bookkeeping. */
class Table {
  constructor(format, mode, opts, seed) {
    this.format = format;
    this.mode = mode;
    this.cols = [...COLS, ...(opts.extraCols ?? [])];
    this.by = "day"; // partition by order_date (day) or by month
    this.clock = T0;
    this.ids = new Ids(seed);
    this.disk = new Map(); // path -> file; only what is on disk now
    this.reg = new Map(); // path -> file; everything ever written, so old versions can be described
    this.rowBytes = opts.rowBytes ?? 40;
    this.fileBytes = opts.fileBytes ?? 1200;
    this.totals = { filesWritten: 0, dataBytesWritten: 0, rowsWritten: 0, commits: 0, rewritten: 0 };
    this.begin();
  }
  partOf(row, by = this.by) {
    return by === "month" ? row.order_date.slice(0, 7) : row.order_date;
  }
  tick(ms = 2300) {
    this.clock += ms;
    return this.clock;
  }
  size(rows) {
    return this.fileBytes + rows * this.rowBytes;
  }
  begin() {
    this.last = { written: [], deleted: [], rowsWritten: 0, dataBytes: 0, rewritten: 0 };
  }
  write(f) {
    f.bytes ??= 300;
    f.at = this.clock;
    this.disk.set(f.path, f);
    this.reg.set(f.path, f);
    this.last.written.push(f.path);
    if (f.rows || f.records) {
      const n = f.rows ? f.rows.length : f.records.upserts.length + f.records.deletes.length;
      this.last.rowsWritten += f.rows ? f.rows.length : f.records.upserts.length;
      this.last.dataBytes += f.bytes;
      this.totals.filesWritten++;
      this.totals.dataBytesWritten += f.bytes;
      this.totals.rowsWritten += f.rows ? n : f.records.upserts.length;
    }
    return f;
  }
  unlink(path) {
    if (this.disk.delete(path)) this.last.deleted.push(path);
  }
  // Make a row match the current columns (old rows have no tip: it reads as null).
  shape(row) {
    return Object.fromEntries(this.cols.map((c) => [c, row[c] ?? null]));
  }
  rows() {
    return this.read().map((r) => this.shape(r)).sort((a, b) => (a.order_id < b.order_id ? -1 : 1));
  }
  // Turn a playground action into row changes, then let the format write them.
  apply(op) {
    this.begin();
    const cur = new Map(this.read().map((r) => [r.order_id, r]));
    const fill = (r) => this.shape({ ...r, tip: r.tip ?? null });
    let res;
    try {
      if (op.type === "insert") res = this.change({ inserts: op.rows.map(fill), updates: [], deletes: [] }, op);
      else if (op.type === "update") {
        if (!cur.has(op.id)) throw new Error(`No order ${op.id}`);
        res = this.change({ inserts: [], updates: [fill({ ...cur.get(op.id), ...op.set })], deletes: [] }, op);
      } else if (op.type === "delete") {
        if (!cur.has(op.id)) throw new Error(`No order ${op.id}`);
        res = this.change({ inserts: [], updates: [], deletes: [op.id] }, op);
      } else if (op.type === "merge") {
        const updates = op.rows.filter((r) => cur.has(r.order_id)).map((r) => fill({ ...cur.get(r.order_id), ...r }));
        const inserts = op.rows.filter((r) => !cur.has(r.order_id)).map(fill);
        res = this.change({ inserts, updates, deletes: [] }, op);
      } else if (op.type === "addColumn") res = this.addColumn(op.name);
      else if (op.type === "repartition") res = this.repartition();
      else if (op.type === "compact") res = this.compact();
      else if (op.type === "rollback") res = this.rollback();
      else if (op.type === "cleanup") res = this.cleanup();
      else throw new Error(`Unknown action ${op.type}`);
    } catch (e) {
      return { ok: false, error: e.message, written: [], deleted: [] };
    }
    if (!res.noop) this.totals.commits++;
    this.totals.rewritten += this.last.rewritten;
    return { ok: true, ...res, written: this.last.written, deleted: this.last.deleted, rowsWritten: this.last.rowsWritten, dataBytes: this.last.dataBytes, rewritten: this.last.rewritten };
  }
  // Files on disk, with what each one is to the current table.
  listing() {
    return [...this.disk.values()].map((f) => ({ path: f.path, kind: f.kind, bytes: f.bytes, status: this.status(f), fresh: this.last.written.includes(f.path) })).sort((a, b) => (a.path < b.path ? -1 : 1));
  }
  // Sizes and counts the playground and the comparison show.
  stats() {
    const files = [...this.disk.values()];
    const data = files.filter((f) => f.rows || f.records || f.kind === "dv" || f.kind === "deletes");
    const plan = this.scanFiles();
    return {
      filesOnDisk: files.length,
      dataFilesOnDisk: data.length,
      storage: data.reduce((n, f) => n + f.bytes, 0),
      readerFiles: plan.length,
      liveBytes: plan.reduce((n, p) => n + (this.reg.get(p)?.bytes ?? 0), 0),
    };
  }
}

const statsOf = (rows, cols) => {
  const minValues = {};
  const maxValues = {};
  const nullCount = {};
  for (const c of cols) {
    const vals = rows.map((r) => r[c]).filter((v) => v != null);
    nullCount[c] = rows.length - vals.length;
    if (!vals.length) continue;
    minValues[c] = vals.reduce((a, b) => (b < a ? b : a));
    maxValues[c] = vals.reduce((a, b) => (b > a ? b : a));
  }
  return { numRecords: rows.length, minValues, maxValues, nullCount };
};

/* ---------------------------------------------------------------- Delta Lake ---- */
// _delta_log/ holds one JSON file per commit: actions that add and remove data files.
// Replay them in order and you have the table. Merge-on-read here means deletion vectors.

const pad20 = (n) => pad(n, 20);
const ENGINE = "Apache-Spark/4.1.1 Delta-Lake/4.3.1";

class Delta extends Table {
  constructor(mode, opts) {
    super("delta", mode, opts, 11);
    this.log = [];
    this.dvs = new Map(); // pathOrInlineDv -> { path, positions, file }
    this.partCol = "order_date";
    this.tableId = this.ids.uuid();
    this.restoredTo = null;
    this.createTable(opts.seed ?? SEED_ROWS);
  }
  get dvOn() {
    return this.mode === "mor";
  }
  schemaString(cols = this.physCols()) {
    return JSON.stringify({ type: "struct", fields: cols.map((c) => ({ name: c, type: TYPES[c], nullable: true, metadata: {} })) });
  }
  physCols() {
    return this.partCol === "order_month" ? [...this.cols, "order_month"] : [...this.cols];
  }
  metaData() {
    return { metaData: { id: this.tableId, format: { provider: "parquet", options: {} }, schemaString: this.schemaString(), partitionColumns: [this.partCol], configuration: this.dvOn ? { "delta.enableDeletionVectors": "true" } : {}, createdTime: T0 } };
  }
  protocol() {
    return this.dvOn
      ? { protocol: { minReaderVersion: 3, minWriterVersion: 7, readerFeatures: ["deletionVectors"], writerFeatures: ["deletionVectors", "invariants", "appendOnly"] } }
      : { protocol: { minReaderVersion: 1, minWriterVersion: 2 } };
  }
  newFile(part, rows) {
    const path = `${this.partCol}=${part}/part-00000-${this.ids.uuid()}.c000.snappy.parquet`;
    const shaped = rows.map((r) => (this.partCol === "order_month" ? { ...r, order_month: part } : { ...r }));
    return this.write({ path, kind: "data", part, rows: shaped, bytes: this.size(rows.length) });
  }
  addAction(f, dv = null, dataChange = true) {
    const statCols = this.physCols().filter((c) => c !== this.partCol);
    const st = { ...statsOf(f.rows, statCols) };
    if (this.dvOn) st.tightBounds = !dv;
    const add = { path: f.path, partitionValues: { [this.partCol]: f.part }, size: f.bytes, modificationTime: f.at, dataChange, stats: JSON.stringify(st) };
    if (dv) add.deletionVector = dv;
    return { add };
  }
  removeAction(add, dataChange = true) {
    const remove = { path: add.path, deletionTimestamp: this.clock, dataChange, extendedFileMetadata: true, partitionValues: add.partitionValues, size: add.size };
    if (add.deletionVector) remove.deletionVector = add.deletionVector;
    remove.stats = JSON.stringify({ numRecords: JSON.parse(add.stats).numRecords });
    return { remove };
  }
  // Every deletion vector made in one commit goes into one .bin file, each at its own offset.
  dvWriter() {
    const uuid = this.ids.uuid();
    const path = `deletion_vector_${uuid}.bin`;
    const z = z85uuid(uuid);
    let offset = 1;
    const file = { path, kind: "dv", vectors: [], bytes: 1 };
    return {
      add: (dataFile, positions) => {
        const sizeInBytes = 34 + 2 * Math.max(0, positions.size - 1);
        const dv = { storageType: "u", pathOrInlineDv: z, offset, sizeInBytes, cardinality: positions.size };
        file.vectors.push({ offset, file: dataFile.path, positions: [...positions].sort((a, b) => a - b) });
        offset += 4 + sizeInBytes + 4;
        file.bytes = offset;
        return dv;
      },
      done: () => {
        if (!file.vectors.length) return;
        this.write(file);
        for (const v of file.vectors) this.dvs.set(`${z}@${v.offset}`, { path, positions: new Set(v.positions), file: v.file });
      },
    };
  }
  dvPositions(dv) {
    return dv ? this.dvs.get(`${dv.pathOrInlineDv}@${dv.offset}`) : null;
  }
  key(add) {
    return `${add.path}#${add.deletionVector ? add.deletionVector.pathOrInlineDv + "@" + add.deletionVector.offset : ""}`;
  }
  // Replay the log up to a version: the add actions still standing are the table.
  snapshot(version = this.log.length - 1) {
    const live = new Map();
    for (const c of this.log.slice(0, version + 1))
      for (const a of c.actions) {
        if (a.add) live.set(this.key(a.add), a.add);
        if (a.remove) live.delete(this.key(a.remove));
      }
    return live;
  }
  // Live rows with where they sit: [{ row, add, pos }]
  located(version) {
    const out = [];
    for (const add of this.snapshot(version).values()) {
      if (!this.disk.has(add.path)) throw new Error(`[FAILED_READ_FILE.FILE_NOT_EXIST] File ${add.path} does not exist. It is possible the underlying files have been updated.`);
      const dv = this.dvPositions(add.deletionVector);
      if (dv && !this.disk.has(dv.path)) throw new Error(`Deletion vector file ${dv.path} does not exist.`);
      this.reg.get(add.path).rows.forEach((row, pos) => {
        if (!dv || !dv.positions.has(pos)) out.push({ row, add, pos });
      });
    }
    return out;
  }
  read(version) {
    return this.located(version).map((x) => x.row);
  }
  scanFiles() {
    const out = [];
    for (const add of this.snapshot().values()) {
      out.push(add.path);
      const dv = this.dvPositions(add.deletionVector);
      if (dv && !out.includes(dv.path)) out.push(dv.path);
    }
    return out;
  }
  commit(operation, params, actions, metrics, { blind = false, isolation = "Serializable", checkpoint = false } = {}) {
    const version = this.log.length;
    const commitInfo = { timestamp: this.clock, operation, operationParameters: params };
    if (version > 0) commitInfo.readVersion = version - 1;
    Object.assign(commitInfo, { isolationLevel: isolation, isBlindAppend: blind, operationMetrics: metrics, engineInfo: ENGINE, txnId: this.ids.uuid() });
    this.log.push({ version, operation, actions: [{ commitInfo }, ...actions], cols: [...this.cols], partCol: this.partCol, by: this.by });
    this.write({ path: `_delta_log/${pad20(version)}.json`, kind: "commit", version, bytes: JSON.stringify(actions).length + 400 });
    this.write({ path: `_delta_log/${pad20(version)}.crc`, kind: "crc", version, bytes: 2000 + 500 * this.snapshot().size });
    if ((version > 0 && version % 10 === 0) || checkpoint) this.checkpoint(version);
    return version;
  }
  checkpoint(version) {
    const live = this.snapshot(version);
    const tombstones = this.log.slice(0, version + 1).flatMap((c) => c.actions.filter((a) => a.remove)).length;
    const size = 2 + live.size + tombstones;
    this.write({ path: `_delta_log/${pad20(version)}.checkpoint.parquet`, kind: "checkpoint", version, adds: [...live.values()].map((a) => a.path), tombstones, size, bytes: 24000 + 400 * size });
    this.lastCheckpoint = { version, size, sizeInBytes: 24000 + 400 * size, numOfAddFiles: live.size };
    this.write({ path: "_delta_log/_last_checkpoint", kind: "lastCheckpoint", bytes: 6150 });
  }
  createTable(rows) {
    const adds = [...groupBy(rows, (r) => this.partOf(r))].map(([p, rs]) => this.addAction(this.newFile(p, rs)));
    this.commit("WRITE", { mode: "ErrorIfExists", partitionBy: JSON.stringify([this.partCol]) }, [this.metaData(), this.protocol(), ...adds], { numFiles: String(adds.length), numOutputRows: String(rows.length), numOutputBytes: String(adds.reduce((n, a) => n + a.add.size, 0)) }, { blind: true });
  }
  change({ inserts, updates, deletes }, op) {
    this.tick();
    const loc = new Map(this.located().map((x) => [x.row.order_id, x]));
    const touched = new Map(); // key -> { add, del:Set, upd:Map(pos->row) }
    const touch = (id) => {
      const x = loc.get(id);
      const k = this.key(x.add);
      if (!touched.has(k)) touched.set(k, { add: x.add, del: new Set(), upd: new Map() });
      return [touched.get(k), x.pos];
    };
    for (const u of updates) {
      const [t, pos] = touch(u.order_id);
      t.del.add(pos);
      t.upd.set(pos, u);
    }
    for (const id of deletes) touch(id)[0].del.add(loc.get(id).pos);
    const actions = [];
    const m = { removed: 0, added: 0, copied: 0, dvs: 0 };
    const newRows = [];
    if (!this.dvOn) {
      // Copy-on-write: rewrite every file that holds a changed row, with all its other rows.
      for (const t of touched.values()) {
        actions.push(this.removeAction(t.add));
        m.removed++;
        const file = this.reg.get(t.add.path);
        const keep = file.rows.flatMap((r, pos) => (t.upd.has(pos) ? [t.upd.get(pos)] : t.del.has(pos) ? [] : [r]));
        m.copied += keep.length - t.upd.size;
        if (keep.length > t.upd.size) this.last.rewritten++;
        if (keep.length) {
          actions.push(this.addAction(this.newFile(file.part, keep)));
          m.added++;
        }
      }
    } else {
      // Deletion vectors: leave the file alone, mark its changed rows deleted, write changed rows anew.
      const w = this.dvWriter();
      for (const t of touched.values()) {
        const file = this.reg.get(t.add.path);
        const old = this.dvPositions(t.add.deletionVector)?.positions ?? new Set();
        const all = new Set([...old, ...t.del]);
        if (all.size < file.rows.length) {
          actions.push(this.addAction(file, w.add(file, all)));
          m.dvs++;
        }
        actions.push(this.removeAction(t.add));
        if (all.size === file.rows.length) m.removed++;
        newRows.push(...t.upd.values());
      }
      w.done();
    }
    for (const [p, rs] of groupBy([...newRows, ...inserts], (r) => this.partOf(r))) {
      actions.push(this.addAction(this.newFile(p, rs)));
      m.added++;
    }
    if (op.type === "insert") {
      this.commit("WRITE", { mode: "Append", partitionBy: "[]" }, actions, { numFiles: String(m.added), numOutputRows: String(inserts.length), numOutputBytes: String(this.last.dataBytes) }, { blind: true });
      return { note: `Appended ${m.added} new file${m.added > 1 ? "s" : ""} and one commit. Nothing old was touched.` };
    }
    const dvNote = m.dvs ? ` ${m.dvs} deletion vector${m.dvs > 1 ? "s" : ""} mark${m.dvs > 1 ? "" : "s"} the old row${m.dvs > 1 ? "s" : ""} as deleted; the original file${m.dvs > 1 ? "s stay" : " stays"} as it is.` : "";
    if (op.type === "update")
      this.commit("UPDATE", { predicate: JSON.stringify([`(order_id = ${op.id})`]) }, actions, { numRemovedFiles: String(m.removed), numCopiedRows: String(m.copied), numDeletionVectorsAdded: String(m.dvs), numAddedFiles: String(m.added), numUpdatedRows: String(updates.length) });
    else if (op.type === "delete")
      this.commit("DELETE", { predicate: JSON.stringify([`(order_id = ${op.id})`]) }, actions, { numRemovedFiles: String(m.removed), numCopiedRows: String(m.copied), numDeletionVectorsAdded: String(m.dvs), numAddedFiles: String(m.added), numDeletedRows: String(deletes.length) });
    else
      this.commit("MERGE", { predicate: JSON.stringify(["(t.order_id = s.order_id)"]), matchedPredicates: JSON.stringify([{ actionType: "update" }]), notMatchedPredicates: JSON.stringify([{ actionType: "insert" }]) }, actions, { numTargetRowsUpdated: String(updates.length), numTargetRowsInserted: String(inserts.length), numTargetRowsCopied: String(m.copied), numTargetFilesAdded: String(m.added), numTargetFilesRemoved: String(m.removed), numTargetDeletionVectorsAdded: String(m.dvs) });
    const rewrote = m.copied ? ` To change ${updates.length + deletes.length} row${updates.length + deletes.length > 1 ? "s" : ""} it copied ${m.copied} unchanged row${m.copied > 1 ? "s" : ""} into new files.` : "";
    return { note: `New commit with add and remove actions.${rewrote}${dvNote} Removed files stay on disk for time travel until VACUUM.` };
  }
  addColumn(name) {
    this.tick();
    if (this.cols.includes(name)) throw new Error(`Column ${name} already exists`);
    this.cols.push(name);
    this.commit("ADD COLUMNS", { columns: JSON.stringify([{ column: { name, type: TYPES[name], nullable: true, metadata: {} } }]) }, [this.metaData()], {}, { blind: true });
    return { note: "One commit with a new metaData action holding the new schema. No data file was touched: old files simply have no tip column, so readers return null." };
  }
  repartition() {
    if (this.by === "month") throw new Error("Already partitioned by month");
    this.tick();
    const live = this.located();
    const removes = [...this.snapshot().values()].map((a) => this.removeAction(a));
    this.by = "month";
    this.partCol = "order_month";
    const adds = [...groupBy(live.map((x) => x.row), (r) => this.partOf(r))].map(([p, rs]) => this.addAction(this.newFile(p, rs)));
    this.commit("WRITE", { mode: "Overwrite", partitionBy: JSON.stringify(["order_month"]) }, [this.metaData(), ...adds, ...removes], { numFiles: String(adds.length), numOutputRows: String(live.length) });
    return { note: `Delta can't change partitioning in place. This is a full rewrite: overwrite the table with partitionBy("order_month") and overwriteSchema, so every one of the ${live.length} rows was written again. (Liquid clustering, ALTER TABLE … CLUSTER BY, avoids this for new tables.)` };
  }
  compact() {
    this.tick();
    const loc = this.located();
    const byPart = groupBy([...this.snapshot().values()], (a) => a.partitionValues[this.partCol]);
    const actions = [];
    let n = 0;
    for (const [p, adds] of byPart) {
      if (adds.length < 2) continue;
      const rows = loc.filter((x) => adds.includes(x.add)).map((x) => x.row);
      for (const a of adds) actions.push(this.removeAction(a, false));
      this.last.rewritten += adds.length;
      actions.unshift(this.addAction(this.newFile(p, rows), null, false));
      n += adds.length;
    }
    if (!actions.length) return { noop: true, note: "OPTIMIZE found nothing to do: every partition already has a single file, so no commit was written." };
    this.commit("OPTIMIZE", { predicate: "[]", zOrderBy: "[]", clusterBy: "[]", auto: false }, actions, { numRemovedFiles: String(n), numAddedFiles: String(actions.filter((a) => a.add).length) }, { isolation: "SnapshotIsolation" });
    return { note: `OPTIMIZE bin-packed ${n} small files into ${actions.filter((a) => a.add).length}, with dataChange: false so streaming readers skip it. Deleted rows were dropped for good. The old files stay until VACUUM.` };
  }
  rollback() {
    const lastData = [...this.log].reverse().find((c) => !c.operation.startsWith("VACUUM"));
    const target = lastData.operation === "RESTORE" ? this.restoredTo - 1 : lastData.version - 1;
    if (target < 0) throw new Error("Nothing to roll back: this is the first version.");
    this.tick();
    const cur = this.snapshot();
    const want = this.snapshot(target);
    const actions = [];
    for (const [k, a] of want)
      if (!cur.has(k)) {
        if (!this.disk.has(a.path)) throw new Error(`RESTORE failed: ${a.path} is gone (VACUUM deleted it). Version ${target} can no longer be restored.`);
        actions.push({ add: { ...a, dataChange: true, modificationTime: this.clock } });
      }
    for (const [k, a] of cur) if (!want.has(k)) actions.push(this.removeAction(a));
    const t = this.log[target];
    const metaChanged = t.cols.join() !== this.cols.join() || t.partCol !== this.partCol;
    this.cols = [...t.cols];
    this.partCol = t.partCol;
    this.by = t.by;
    if (metaChanged) actions.unshift(this.metaData(), this.protocol());
    this.restoredTo = target;
    this.commit("RESTORE", { version: target, timestamp: null }, actions, { numRestoredFiles: String(actions.filter((a) => a.add).length), numRemovedFiles: String(actions.filter((a) => a.remove).length), numOfFilesAfterRestore: String(want.size) }, { checkpoint: true });
    return { note: `RESTORE TO VERSION AS OF ${target} wrote a new commit that re-adds that version's files and removes the rest. History is kept: the version you rolled back from is still there. Delta also wrote a checkpoint.` };
  }
  cleanup() {
    this.tick();
    const keep = new Set(this.scanFiles());
    const doomed = [...this.disk.values()].filter((f) => (f.kind === "data" || f.kind === "dv") && !keep.has(f.path));
    this.commit("VACUUM START", { retentionCheckEnabled: false, defaultRetentionMillis: 604800000, specifiedRetentionMillis: 0 }, [], { numFilesToDelete: String(doomed.length), sizeOfDataToDelete: String(doomed.reduce((n, f) => n + f.bytes, 0)) }, { blind: true, isolation: "SnapshotIsolation" });
    for (const f of doomed) this.unlink(f.path);
    this.write({ path: "_delta_log/_last_vacuum_info", kind: "vacuumInfo", bytes: 3 });
    this.commit("VACUUM END", { status: "COMPLETED" }, [], { numDeletedFiles: String(doomed.length), numVacuumedDirectories: String(new Set([...this.disk.keys()].map((p) => p.split("/")[0])).size) }, { blind: true, isolation: "SnapshotIsolation" });
    return { note: `VACUUM deleted ${doomed.length} file${doomed.length === 1 ? "" : "s"} no current version needs. Here it runs with RETAIN 0 HOURS to show the effect; the default keeps 7 days. The log still lists old versions, but their data files are gone: time travel to them now fails.` };
  }
  status(f) {
    if (f.kind === "data" || f.kind === "dv") return this.scanFiles().includes(f.path) ? "live" : "old";
    if (f.kind === "crc" || f.kind === "vacuumInfo") return "house";
    return "meta";
  }
  versions() {
    return this.log.map((c) => ({ id: c.version, label: `v${c.version}`, op: c.operation }));
  }
}

/* ------------------------------------------------------------- Apache Iceberg ---- */
// A tree of metadata: the catalog points to the current metadata.json, which lists snapshots;
// each snapshot has a manifest list, which lists manifests, which list data and delete files.

const LOCATION = "s3://lake/shop/orders";

class Iceberg extends Table {
  constructor(mode, opts) {
    super("iceberg", mode, opts, 22);
    this.uuid = this.ids.uuid();
    this.metas = []; // { path, doc }
    this.snaps = []; // every snapshot ever made; expired ones are flagged
    this.current = null;
    this.manifests = new Map();
    this.schemas = [{ id: 0, cols: [...this.cols] }];
    this.specs = [{ id: 0, by: "day" }];
    this.spec = 0;
    this.seq = 0;
    this.task = 0;
    this.writeMetadata(); // CREATE TABLE: metadata only, no snapshot yet
    this.tick();
    this.change({ inserts: (opts.seed ?? SEED_ROWS).map((r) => ({ ...r })), updates: [], deletes: [] }, { type: "insert" });
  }
  partDir(part, specId = this.spec) {
    return this.specs[specId].by === "month" ? `order_date_month=${part}` : `order_date=${part}`;
  }
  snap(id = this.current) {
    return this.snaps.find((s) => s.id === id);
  }
  liveEntries(s = this.snap()) {
    if (!s) return [];
    return s.manifests.flatMap((mp) => this.manifests.get(mp).entries.filter((e) => e.status !== 2)).map((e) => this.reg.get(e.path));
  }
  located(id = this.current) {
    if (id === null) return [];
    const s = this.snap(id);
    if (!s || s.expired) throw new Error(`Snapshot not found: ${id}`);
    const files = this.liveEntries(s);
    for (const f of files) if (!this.disk.has(f.path)) throw new Error(`File not found: ${f.path} (deleted when snapshots expired)`);
    const dels = files.filter((f) => f.content === 1);
    const out = [];
    for (const f of files.filter((f) => f.content === 0)) {
      const gone = new Set(dels.filter((d) => d.seq >= f.seq).flatMap((d) => d.deletes.filter((x) => x.file === f.path).map((x) => x.pos)));
      f.rows.forEach((row, pos) => gone.has(pos) || out.push({ row, file: f, pos }));
    }
    return out;
  }
  read(id) {
    return this.located(id).map((x) => x.row);
  }
  scanFiles() {
    return this.liveEntries().map((f) => f.path);
  }
  newData(part, rows, rowLevel, uuid, n) {
    const name = rowLevel ? `00000-${this.task}-${uuid}-${pad(n, 5)}.parquet` : `00000-${this.task}-${uuid}-0-${pad(n, 5)}.parquet`;
    return this.write({ path: `data/${this.partDir(part)}/${name}`, kind: "data", content: 0, part, spec: this.spec, rows: rows.map((r) => ({ ...r })), seq: this.seq + 1, bytes: this.size(rows.length) });
  }
  newDeletes(part, deletes, uuid, n, specId) {
    return this.write({ path: `data/${this.partDir(part, specId)}/00000-${this.task}-${uuid}-${pad(n, 5)}-deletes.parquet`, kind: "deletes", content: 1, part, spec: specId, deletes, seq: this.seq + 1, bytes: 1400 + 30 * deletes.length });
  }
  commit(operation, { addData = [], removeData = [], addDel = [], removeDel = [] }) {
    const parent = this.snap();
    const id = this.ids.snapshotId();
    const seq = ++this.seq;
    const uuid = this.ids.uuid();
    let k = 0;
    const mk = (content, entries, specId = this.spec) => {
      const path = `metadata/${uuid}-m${k++}.avro`;
      this.manifests.set(path, { path, content, spec: specId, addedSnapshot: id, seq, entries });
      this.write({ path, kind: "manifest", bytes: 7000 + 120 * entries.length });
      return path;
    };
    const removed = new Set([...removeData, ...removeDel].map((f) => f.path));
    const kept = { 0: [], 1: [] };
    for (const mp of parent?.manifests ?? []) {
      const m = this.manifests.get(mp);
      const live = m.entries.filter((e) => e.status !== 2);
      if (live.some((e) => removed.has(e.path))) kept[m.content].push(mk(m.content, live.map((e) => (removed.has(e.path) ? { ...e, status: 2, snapshotId: id } : { ...e, status: 0 })), m.spec));
      else if (live.length) kept[m.content].push(mp);
    }
    const added = (files) => files.map((f) => ({ status: 1, snapshotId: id, seq, path: f.path }));
    const manifests = [...(addData.length ? [mk(0, added(addData))] : []), ...kept[0], ...(addDel.length ? [mk(1, added(addDel))] : []), ...kept[1]];
    const manifestList = `metadata/snap-${id}-1-${uuid}.avro`;
    this.write({ path: manifestList, kind: "manifestList", bytes: 4400 + 70 * manifests.length });
    const s = { id, parent: parent?.id ?? null, seq, ts: this.clock, operation, manifestList, manifests, schema: this.schemas.at(-1).id };
    this.snaps.push(s);
    this.current = id;
    const live = this.liveEntries(s);
    const sum = (fs, f) => fs.reduce((n, x) => n + f(x), 0);
    const recs = (f) => (f.rows ? f.rows.length : f.deletes.length);
    s.summary = Object.fromEntries(
      Object.entries({
        operation,
        "added-data-files": addData.length,
        "deleted-data-files": removeData.length,
        "added-position-delete-files": addDel.length,
        "removed-position-delete-files": removeDel.length,
        "added-records": sum(addData, recs),
        "deleted-records": sum(removeData, recs),
        "added-position-deletes": sum(addDel, recs),
        "total-records": sum(live.filter((f) => f.content === 0), recs),
        "total-data-files": live.filter((f) => f.content === 0).length,
        "total-delete-files": live.filter((f) => f.content === 1).length,
        "total-position-deletes": sum(live.filter((f) => f.content === 1), recs),
      })
        .filter(([key, v]) => key.startsWith("total") || key === "operation" || v)
        .map(([key, v]) => [key, String(v)]),
    );
    this.writeMetadata();
    return s;
  }
  writeMetadata() {
    const n = this.metas.length;
    const path = `metadata/${pad(n, 5)}-${this.ids.uuid()}.metadata.json`;
    const live = this.snaps.filter((s) => !s.expired);
    const props = this.mode === "mor" ? { "write.delete.mode": "merge-on-read", "write.update.mode": "merge-on-read", "write.merge.mode": "merge-on-read" } : {};
    this.log ??= [];
    if (this.current && this.log.at(-1)?.id !== this.current) this.log.push({ id: this.current, ts: this.clock });
    const doc = {
      "format-version": 2,
      "table-uuid": this.uuid,
      location: LOCATION,
      "last-sequence-number": this.seq,
      "last-updated-ms": this.clock,
      "last-column-id": this.cols.length,
      "current-schema-id": this.schemas.at(-1).id,
      schemas: this.schemas.map((s) => ({ type: "struct", "schema-id": s.id, fields: s.cols.map((c, i) => ({ id: i + 1, name: c, required: false, type: c === "order_date" ? "date" : TYPES[c] })) })),
      "default-spec-id": this.spec,
      "partition-specs": this.specs.map((s) => ({ "spec-id": s.id, fields: [s.by === "month" ? { name: "order_date_month", transform: "month", "source-id": 5, "field-id": 1001 } : { name: "order_date", transform: "identity", "source-id": 5, "field-id": 1000 }] })),
      "last-partition-id": 999 + this.specs.length,
      "default-sort-order-id": 0,
      "sort-orders": [{ "order-id": 0, fields: [] }],
      properties: props,
      ...(this.current ? { "current-snapshot-id": `#${this.current}` } : {}),
      refs: this.current ? { main: { "snapshot-id": `#${this.current}`, type: "branch" } } : {},
      snapshots: live.map((s) => ({ "sequence-number": s.seq, "snapshot-id": `#${s.id}`, ...(s.parent ? { "parent-snapshot-id": `#${s.parent}` } : {}), "timestamp-ms": s.ts, summary: s.summary, "manifest-list": `${LOCATION}/${s.manifestList}`, "schema-id": s.schema })),
      statistics: [],
      "snapshot-log": this.log.filter((l) => live.some((s) => s.id === l.id)).map((l) => ({ "timestamp-ms": l.ts, "snapshot-id": `#${l.id}` })),
      "metadata-log": this.metas.map((m) => ({ "timestamp-ms": m.ts, "metadata-file": `${LOCATION}/${m.path}` })),
    };
    this.metas.push({ path, ts: this.clock, doc });
    this.write({ path, kind: "metadata", bytes: json(doc).length });
  }
  get pointer() {
    return this.metas.at(-1).path;
  }
  change({ inserts, updates, deletes }, op) {
    const loc = new Map(this.located().map((x) => [x.row.order_id, x]));
    const hit = groupBy([...updates.map((u) => u.order_id), ...deletes].map((id) => loc.get(id)), (x) => x.file.path);
    const upd = new Map(updates.map((u) => [u.order_id, u]));
    this.task++;
    const uuid = this.ids.uuid();
    let n = 0;
    const addData = [];
    const removeData = [];
    const addDel = [];
    const rowLevel = updates.length + deletes.length > 0;
    const fresh = [...inserts];
    if (this.mode === "cow") {
      for (const [path, xs] of hit) {
        const f = this.reg.get(path);
        removeData.push(f);
        const ids = new Set(xs.map((x) => x.row.order_id));
        const keep = this.located().filter((x) => x.file === f).flatMap((x) => (upd.has(x.row.order_id) ? [upd.get(x.row.order_id)] : ids.has(x.row.order_id) ? [] : [x.row]));
        if (keep.length > xs.filter((x) => upd.has(x.row.order_id)).length) this.last.rewritten++;
        if (keep.length) addData.push(this.newData(this.partOf(keep[0]), keep, true, uuid, ++n));
      }
    } else {
      // Merge-on-read: a position delete file per partition says "row N of file F is gone".
      for (const [part, xs] of groupBy([...hit.values()].flat(), (x) => x.file.part + "|" + x.file.spec)) {
        const d = this.newDeletes(xs[0].file.part, xs.map((x) => ({ file: x.file.path, pos: x.pos })), uuid, ++n, xs[0].file.spec);
        addDel.push(d);
        void part;
      }
      fresh.push(...updates);
    }
    for (const [p, rs] of groupBy(fresh, (r) => this.partOf(r))) addData.push(this.newData(p, rs, rowLevel, uuid, ++n));
    const opName = !rowLevel ? "append" : !addData.length ? "delete" : "overwrite";
    this.commit(opName, { addData, removeData, addDel });
    if (!rowLevel) return { note: "A new snapshot: one new manifest lists the new files, the old manifests are reused as they are, and a new metadata.json points at it. The catalog now points at that metadata.json." };
    if (this.mode === "cow") return { note: `Copy-on-write: ${removeData.length} data file${removeData.length > 1 ? "s were" : " was"} rewritten with ${addData.reduce((k, f) => k + f.rows.length, 0)} rows. Manifests that listed the old file were rewritten too, marking it DELETED. The old file stays for time travel until snapshots expire.` };
    return { note: `Merge-on-read: no data file was rewritten. A position delete file records which row of which file is gone${updates.length ? ", and the new version of the row goes into a small new data file" : ""}. Readers now merge them.` };
  }
  addColumn(name) {
    this.tick();
    if (this.cols.includes(name)) throw new Error(`Column ${name} already exists`);
    this.cols.push(name);
    this.schemas.push({ id: this.schemas.length, cols: [...this.cols] });
    this.writeMetadata();
    return { note: "Only a new metadata.json with schema-id 1 and a new field id 6. No snapshot, no data file touched. Columns are tracked by id, not name, so renames and drops are just as cheap." };
  }
  repartition() {
    if (this.by === "month") throw new Error("Already partitioned by month");
    this.tick();
    this.by = "month";
    this.specs.push({ id: 1, by: "month" });
    this.spec = 1;
    this.writeMetadata();
    return { note: "Partition evolution: a new metadata.json adds spec 1, month(order_date), and makes it the default. Nothing was rewritten. Old files keep spec 0 (one folder per day); new writes use spec 1 (one folder per month). Queries plan each spec separately." };
  }
  compact() {
    this.tick();
    const live = this.liveEntries();
    const loc = this.located();
    const groups = groupBy(live.filter((f) => f.content === 0), (f) => f.spec + "|" + f.part);
    const dels = live.filter((f) => f.content === 1);
    const removeData = [];
    const addData = [];
    this.task++;
    const uuid = this.ids.uuid();
    let n = 0;
    for (const files of groups.values()) {
      const hasDeletes = dels.some((d) => d.deletes.some((x) => files.some((f) => f.path === x.file)));
      if (files.length < 2 && !hasDeletes) continue;
      removeData.push(...files);
      this.last.rewritten += files.length;
      for (const [p, rs] of groupBy(loc.filter((x) => files.includes(x.file)).map((x) => x.row), (r) => this.partOf(r))) addData.push(this.newData(p, rs, false, uuid, ++n));
    }
    if (!removeData.length) return { noop: true, note: "rewrite_data_files found nothing to do: each partition has one file and no deletes." };
    const gone = new Set(removeData.map((f) => f.path));
    const removeDel = dels.filter((d) => d.deletes.every((x) => gone.has(x.file)));
    this.commit("replace", { addData, removeData, removeDel });
    return { note: `rewrite_data_files made a "replace" snapshot: ${removeData.length} files (and ${removeDel.length} delete file${removeDel.length === 1 ? "" : "s"}) became ${addData.length}, written with the current partition spec. The table's rows didn't change.` };
  }
  rollback() {
    const s = this.snap();
    const parent = s.parent && this.snap(s.parent);
    if (!parent || parent.expired) throw new Error("No earlier snapshot to roll back to (it was expired).");
    this.tick();
    this.current = parent.id;
    this.writeMetadata();
    return { note: `rollback_to_snapshot only writes a new metadata.json whose current-snapshot-id is the parent snapshot. No data moves, and the snapshot you left is still listed, so you could roll forward again.` };
  }
  cleanup() {
    this.tick();
    const cur = this.snap();
    const expired = this.snaps.filter((s) => !s.expired && s.id !== cur.id);
    for (const s of expired) s.expired = true;
    const keep = new Set([cur.manifestList, ...cur.manifests, ...this.liveEntries(cur).map((f) => f.path)]);
    for (const f of [...this.disk.values()]) if (["manifestList", "manifest", "data", "deletes"].includes(f.kind) && !keep.has(f.path)) this.unlink(f.path);
    this.writeMetadata();
    return { note: `expire_snapshots removed ${expired.length} snapshot${expired.length === 1 ? "" : "s"} from the metadata and deleted the manifest lists, manifests, and data files only they used. Here it keeps just the current snapshot; the default expires snapshots older than 5 days. Time travel to an expired snapshot fails.` };
  }
  status(f) {
    if (f.kind === "data" || f.kind === "deletes") return this.scanFiles().includes(f.path) ? "live" : "old";
    if (f.kind === "manifest") return this.snap().manifests.includes(f.path) ? "meta" : "oldmeta";
    if (f.kind === "manifestList") return this.snap().manifestList === f.path ? "meta" : "oldmeta";
    if (f.kind === "metadata") return f.path === this.pointer ? "meta" : "oldmeta";
    return "meta";
  }
  versions() {
    return this.snaps.map((s) => ({ id: s.id, label: `…${s.id.slice(-4)}`, op: s.operation, expired: !!s.expired, current: s.id === this.current }));
  }
}

/* ---------------------------------------------------------------- Apache Hudi ---- */
// .hoodie/timeline/ holds instants: every action, with when it was requested and completed.
// Data lives in file groups: a base file plus, in merge-on-read, log files of later changes.

class Hudi extends Table {
  constructor(mode, opts) {
    super("hudi", mode, opts, 33);
    // Spark writers compact merge-on-read tables inline every 5 deltacommits unless async compaction is on
    // (DataSourceUtils.createHoodieConfig, hoodie.compact.inline.max.delta.commits = 5). 0 = never, like a
    // Flink job with compaction.async.enabled=false and no offline compaction job.
    this.compactEvery = opts.compactEvery ?? 5;
    this.timeline = []; // { t, c, action, meta, files }
    this.groups = new Map(); // fileId -> { fileId, part, slices: [{ instant, base, logs }], replaced }
    this.stage = 19;
    this.partField = "order_date";
    this.write({ path: ".hoodie/hoodie.properties", kind: "props", bytes: 1275 });
    this.write({ path: ".hoodie/.index_defs/index.json", kind: "house", bytes: 386 });
    this.write({ path: ".hoodie/metadata/", kind: "mdt", bytes: 0 });
    this.tick();
    this.change({ inserts: (opts.seed ?? SEED_ROWS).map((r) => ({ ...r })), updates: [], deletes: [] }, { type: "insert" });
  }
  get writeAction() {
    return this.mode === "mor" ? "deltacommit" : "commit";
  }
  instant(ms) {
    return iso(ms).replace(/[-:TZ.]/g, "").slice(0, 17);
  }
  token(i = 0) {
    this.stage += 1;
    return `${i}-${this.stage}-${this.stage + 13 + i}`;
  }
  begin_(action, requestedAs = action) {
    const t = this.instant(this.tick());
    this.write({ path: `.hoodie/timeline/${t}.${requestedAs}.requested`, kind: "requested", bytes: 0 });
    this.write({ path: `.hoodie/timeline/${t}.${requestedAs === "compaction" || requestedAs === "clustering" ? requestedAs : action}.inflight`, kind: "inflight", bytes: 3500 });
    return t;
  }
  complete(t, action, meta, requestedAs = action) {
    const c = this.instant(this.tick(1800));
    const inst = { t, c, action, requestedAs, meta, path: `.hoodie/timeline/${t}_${c}.${action}` };
    this.timeline.push(inst);
    this.write({ path: inst.path, kind: "instant", instant: inst, bytes: 3900 + 200 * Object.keys(meta.partitionToWriteStats ?? meta.partitionMetadata ?? {}).length });
    this.stage += 10;
    return inst;
  }
  partPath(part) {
    return `${this.partField}=${part}`;
  }
  ensurePart(part) {
    const p = `${this.partPath(part)}/.hoodie_partition_metadata`;
    if (!this.disk.has(p)) this.write({ path: p, kind: "house", bytes: 96 });
  }
  // A file group's rows as of an instant: its latest base file, then each log file on top, in order.
  groupRows(g, upto) {
    const done = new Set(this.timeline.map((i) => i.t));
    const slice = [...g.slices].reverse().find((s) => s.instant <= upto && done.has(s.instant));
    if (!slice) return null;
    const files = [slice.base, ...slice.logs.filter((l) => this.reg.get(l).instant <= upto && done.has(this.reg.get(l).instant))].filter(Boolean);
    for (const p of files) if (!this.disk.has(p)) throw new Error("Cleaner cleaned up the timestamp of interest. Please ensure sufficient commits are retained with cleaner for Timestamp as of query to work");
    const rows = new Map();
    for (const p of files) {
      const f = this.reg.get(p);
      if (f.rows) for (const r of f.rows) rows.set(r.order_id, r);
      else {
        for (const r of f.records.upserts) rows.set(r.order_id, r);
        for (const k of f.records.deletes) rows.delete(k);
      }
    }
    return { rows: [...rows.values()], files };
  }
  liveGroups(upto) {
    const replacedBy = (g) => g.replaced && g.replaced <= upto;
    return [...this.groups.values()].filter((g) => !replacedBy(g));
  }
  latest() {
    return this.timeline.at(-1)?.t ?? "0";
  }
  read(upto = this.latest()) {
    if (!this.timeline.some((i) => i.t <= upto) && upto !== this.latest()) throw new Error(`No commit at or before ${upto}`);
    return this.liveGroups(upto).flatMap((g) => this.groupRows(g, upto)?.rows ?? []);
  }
  scanFiles() {
    const up = this.latest();
    return this.liveGroups(up).flatMap((g) => this.groupRows(g, up)?.files ?? []);
  }
  // Read-optimized query: base files only, so it skips (and misses) changes still in log files.
  readOptimized() {
    return this.liveGroups(this.latest()).flatMap((g) => {
      const s = g.slices.at(-1);
      return s.base ? this.reg.get(s.base).rows : [];
    });
  }
  // Hudi adds five meta columns to every record it writes. Log records name their file group
  // (fileId) in _hoodie_file_name, as HoodieAppendHandle does; base records name the base file.
  withMeta(rows, t, part, fileName) {
    return rows.map((r, i) => ({ _hoodie_commit_time: r._hoodie_commit_time ?? t, _hoodie_commit_seqno: r._hoodie_commit_seqno ?? `${t}_0_${i}`, _hoodie_record_key: r.order_id, _hoodie_partition_path: this.partPath(part), _hoodie_file_name: fileName, ...this.strip(r) }));
  }
  strip(r) {
    const o = { ...r };
    for (const k of Object.keys(o)) if (k.startsWith("_hoodie_")) delete o[k];
    return o;
  }
  newBase(g, rows, t, i = 0) {
    const name = `${g.fileId}_${this.token(i)}_${t}.parquet`;
    const path = `${this.partPath(g.part)}/${name}`;
    this.ensurePart(g.part);
    this.write({ path, kind: "base", fileId: g.fileId, part: g.part, instant: t, rows: this.withMeta(rows, t, g.part, name), bytes: this.size(rows.length) });
    g.slices.push({ instant: t, base: path, logs: [] });
    return path;
  }
  newLog(g, records, t, i = 0) {
    const path = `${this.partPath(g.part)}/.${g.fileId}_${t}.log.1_${this.token(i)}`;
    this.write({ path, kind: "log", fileId: g.fileId, part: g.part, instant: t, records: { upserts: records.upserts.map((r) => this.withMeta([r], t, g.part, g.fileId)[0]), deletes: records.deletes }, bytes: 900 + this.rowBytes * (records.upserts.length + records.deletes.length) });
    g.slices.at(-1).logs.push(path);
    return path;
  }
  newGroup(part) {
    const g = { fileId: `${this.ids.uuid()}-0`, part, slices: [] };
    this.groups.set(g.fileId, g);
    return g;
  }
  stat(g, path, extra) {
    return { fileId: g.fileId, path, prevCommit: extra.prev ?? "null", numWrites: extra.writes ?? 0, numDeletes: extra.deletes ?? 0, numUpdateWrites: extra.updates ?? 0, numInserts: extra.inserts ?? 0, totalWriteBytes: this.reg.get(path).bytes, partitionPath: this.partPath(g.part), totalLogBlocks: extra.logBlocks ?? 0, fileSizeInBytes: this.reg.get(path).bytes, ...(extra.prevBase ? { prevBaseFile: extra.prevBase } : {}) };
  }
  avroSchema() {
    return JSON.stringify({ type: "record", name: "orders_record", namespace: "hoodie.orders", fields: this.cols.map((c) => ({ name: c, type: ["null", TYPES[c]], default: null })) });
  }
  change(c, op) {
    const res = this.writeChange(c, op);
    if (this.mode !== "mor" || !this.compactEvery) return res;
    const n = this.timeline.slice(this.timeline.findLastIndex((i) => i.requestedAs === "compaction") + 1).filter((i) => i.action === "deltacommit").length;
    if (n < this.compactEvery) return res;
    const done = this.compact();
    if (done.noop) return res;
    return { note: `${res.note} Then Hudi compacted inline: that was deltacommit number ${n} since the last compaction, and Spark writers compact merge-on-read tables every ${this.compactEvery} deltacommits by default.` };
  }
  writeChange({ inserts, updates, deletes }, op) {
    const up = this.latest();
    const where = new Map();
    for (const g of this.liveGroups(up)) for (const r of this.groupRows(g, up)?.rows ?? []) where.set(r.order_id, g);
    const t = this.begin_(this.writeAction);
    const stats = {};
    const push = (g, s) => (stats[this.partPath(g.part)] ||= []).push(s);
    const touched = new Map(); // fileId -> { g, upserts, deletes, inserts }
    const T = (g) => touched.get(g.fileId) || touched.set(g.fileId, { g, upserts: [], deletes: [], inserts: [] }).get(g.fileId);
    for (const u of updates) T(where.get(u.order_id)).upserts.push(u);
    for (const id of deletes) T(where.get(id)).deletes.push(id);
    // Inserts: Hudi packs new records into an existing small file group of the partition
    // (in merge-on-read, only one with no log files); otherwise it starts a new file group.
    for (const [part, rs] of groupBy(inserts, (r) => this.partOf(r))) {
      const small = this.liveGroups(up).find((g) => g.part === part && (this.mode === "cow" || (g.slices.at(-1).logs.length === 0 && !touched.has(g.fileId))));
      const g = small ?? this.newGroup(part);
      T(g).inserts.push(...rs);
    }
    let i = 0;
    let rewritten = 0;
    let logs = 0;
    let packed = false;
    for (const { g, upserts, deletes: dels, inserts: ins } of touched.values()) {
      const cur = this.groupRows(g, up);
      if (cur && ins.length) packed = true;
      const prevBase = cur ? g.slices.at(-1).base : null;
      const prev = g.slices.at(-1)?.instant;
      if (this.mode === "mor" && (upserts.length || dels.length)) {
        const path = this.newLog(g, { upserts, deletes: dels }, t, i++);
        push(g, this.stat(g, path, { prev, writes: upserts.length, updates: upserts.length, deletes: dels.length, logBlocks: 1 }));
        logs++;
        if (ins.length) throw new Error("internal: inserts routed to a group with logs");
      } else {
        const map = new Map((cur?.rows ?? []).map((r) => [r.order_id, r]));
        for (const u of upserts) map.set(u.order_id, { ...map.get(u.order_id), ...u, _hoodie_commit_time: undefined, _hoodie_commit_seqno: undefined });
        for (const id of dels) map.delete(id);
        for (const r of ins) map.set(r.order_id, r);
        const rows = [...map.values()];
        if (cur) rewritten += cur.rows.length - upserts.length - dels.length;
        if (cur && cur.rows.length > upserts.length + dels.length) this.last.rewritten++;
        const path = this.newBase(g, rows, t, i++);
        push(g, this.stat(g, path, { prev: prev ?? "null", writes: rows.length, updates: upserts.length, deletes: dels.length, inserts: ins.length, prevBase: prevBase?.split("/").pop() }));
      }
    }
    const operationType = op.type === "insert" ? "INSERT" : op.type === "delete" ? "DELETE" : "UPSERT";
    this.complete(t, this.writeAction, { partitionToWriteStats: stats, compacted: false, extraMetadata: { schema: this.avroSchema() }, operationType });
    if (op.type === "insert" && !rewritten && this.timeline.length === 1) return { note: `The first ${this.writeAction}: one file group per partition, each starting with a base file named <fileId>_<writeToken>_<instant>.parquet.` };
    if (this.mode === "mor" && logs) return { note: `A deltacommit. The changed file group${logs > 1 ? "s" : ""} got a log file (.<fileId>_<instant>.log.1_…) holding just the change; the base file wasn't touched. Snapshot queries merge base + logs; read-optimized queries see only base files.` };
    return { note: `A ${this.writeAction}. Each touched file group got a new base file with the new instant: a new file slice${rewritten ? `, copying ${rewritten} unchanged record${rewritten > 1 ? "s" : ""}` : ""}. ${packed ? "Hudi packed the new records into the partition's existing small file group instead of creating a tiny new file. " : ""}Old slices stay until the cleaner runs.` };
  }
  addColumn(name) {
    if (this.cols.includes(name)) throw new Error(`Column ${name} already exists`);
    this.cols.push(name);
    const t = this.begin_(this.writeAction);
    this.complete(t, this.writeAction, { partitionToWriteStats: {}, compacted: false, extraMetadata: { schema: this.avroSchema() }, operationType: "ALTER_SCHEMA" });
    return { note: `ALTER TABLE ADD COLUMNS writes a ${this.writeAction} that changes no files: it only carries the new schema. Records written before simply have no tip.` };
  }
  repartition() {
    if (this.by === "month") throw new Error("Already partitioned by month");
    const rows = this.read();
    // Writing with a new partition field fails ("Config conflict: PartitionPath order_month order_date"),
    // so the only way is mode("overwrite"), which deletes the table and creates it again.
    for (const p of [...this.disk.keys()]) if (p !== ".hoodie/hoodie.properties" && p !== ".hoodie/.index_defs/index.json" && p !== ".hoodie/metadata/") this.unlink(p);
    this.timeline = [];
    this.groups = new Map();
    this.by = "month";
    this.partField = "order_month";
    this.write({ path: ".hoodie/hoodie.properties", kind: "props", bytes: 1276 });
    const t = this.begin_(this.writeAction);
    const stats = {};
    let i = 0;
    for (const [part, rs] of groupBy(rows, (r) => this.partOf(r))) {
      const g = this.newGroup(part);
      const path = this.newBase(g, rs.map((r) => this.strip(r)), t, i++);
      (stats[this.partPath(part)] ||= []).push(this.stat(g, path, { writes: rs.length, inserts: rs.length }));
    }
    this.complete(t, this.writeAction, { partitionToWriteStats: stats, compacted: false, extraMetadata: { schema: this.avroSchema() }, operationType: "INSERT" });
    return { note: `Hudi can't change partition fields: writing with order_month fails with "Config conflict: PartitionPath". mode("overwrite") deleted the whole table and wrote all ${rows.length} rows again into a new one. The timeline starts over, so earlier instants are gone.` };
  }
  compact() {
    const up = this.latest();
    if (this.mode === "mor") {
      const due = this.liveGroups(up).filter((g) => g.slices.at(-1).logs.length);
      if (!due.length) return { noop: true, note: "Nothing to compact: no file group has log files." };
      const t = this.begin_("commit", "compaction");
      const stats = {};
      due.forEach((g, i) => {
        this.last.rewritten++;
        const cur = this.groupRows(g, up);
        const prevBase = g.slices.at(-1).base;
        const path = this.newBase(g, cur.rows.map((r) => this.strip(r)), t, i);
        (stats[this.partPath(g.part)] ||= []).push(this.stat(g, path, { prev: g.slices.at(-2).instant, writes: cur.rows.length, logBlocks: g.slices.at(-2).logs.length, prevBase: prevBase?.split("/").pop() }));
      });
      this.complete(t, "commit", { partitionToWriteStats: stats, compacted: true, extraMetadata: { schema: this.avroSchema() }, operationType: "COMPACT" }, "compaction");
      return { note: `Compaction merged the logs of ${due.length} file group${due.length > 1 ? "s" : ""} into new base files: requested as .compaction.requested, completed as a commit. Readers open one file per group again. The old slices stay until the cleaner runs.` };
    }
    // Copy-on-write has no logs; clustering merges a partition's small file groups instead.
    const parts = groupBy(this.liveGroups(up), (g) => g.part);
    const due = [...parts].filter(([, gs]) => gs.length > 1);
    if (!due.length) return { noop: true, note: "Nothing to cluster: every partition has a single file group. (Copy-on-write tables have no log files to compact.)" };
    const t = this.begin_("replacecommit", "clustering");
    const stats = {};
    const replace = {};
    due.forEach(([part, gs], i) => {
      const rows = gs.flatMap((g) => this.groupRows(g, up).rows.map((r) => this.strip(r)));
      const g = this.newGroup(part);
      const path = this.newBase(g, rows, t, i);
      (stats[this.partPath(part)] ||= []).push(this.stat(g, path, { writes: rows.length }));
      replace[this.partPath(part)] = gs.map((x) => x.fileId);
      this.last.rewritten += gs.length;
      for (const old of gs) old.replaced = t;
    });
    this.complete(t, "replacecommit", { partitionToWriteStats: stats, partitionToReplaceFileIds: replace, compacted: false, extraMetadata: { schema: this.avroSchema() }, operationType: "CLUSTER" }, "clustering");
    return { note: "Copy-on-write tables have nothing to compact, so this ran clustering: a replacecommit that swaps a partition's small file groups for one new file group. The replaced groups stay until the cleaner runs." };
  }
  rollback() {
    const last = [...this.timeline].reverse().find((i) => ["commit", "deltacommit", "replacecommit"].includes(i.action));
    if (!last || this.timeline.indexOf(last) === 0) throw new Error("Nothing to roll back.");
    const later = this.timeline.slice(this.timeline.indexOf(last) + 1);
    if (later.some((i) => i.action === "clean")) throw new Error(`Failed to rollback commits ${last.t}: a clean ran after it. Hudi only rolls back the latest commits.`);
    const t = this.begin_("rollback");
    const deleted = {};
    for (const [p, f] of this.disk) {
      if (f.instant === last.t && (f.kind === "base" || f.kind === "log")) {
        (deleted[this.partPath(f.part)] ||= []).push(p);
        this.unlink(p);
      }
    }
    for (const p of [...this.disk.keys()]) if (p.startsWith(`.hoodie/timeline/${last.t}`)) this.unlink(p);
    this.timeline.splice(this.timeline.indexOf(last), 1);
    for (const g of this.groups.values()) {
      g.slices = g.slices.filter((s) => s.instant !== last.t).map((s) => ({ ...s, logs: s.logs.filter((l) => this.disk.has(l)) }));
      if (g.replaced === last.t) delete g.replaced;
      if (!g.slices.length) this.groups.delete(g.fileId);
    }
    this.complete(t, "rollback", { startRollbackTime: t, totalFilesDeleted: Object.values(deleted).flat().length, commitsRollback: [last.t], partitionMetadata: Object.fromEntries(Object.entries(deleted).map(([k, v]) => [k, { partitionPath: k, successDeleteFiles: v, failedDeleteFiles: [] }])) });
    return { note: `Rollback deleted the files instant ${last.t} wrote and removed that instant from the timeline, then recorded a .rollback instant. Unlike Delta and Iceberg, the undone change is gone for good.` };
  }
  cleanup() {
    const t = this.begin_("clean");
    const parts = {};
    let total = 0;
    const up = this.latest();
    for (const g of [...this.groups.values()]) {
      const keep = g.replaced && g.replaced <= up ? [] : [g.slices.at(-1)];
      for (const s of g.slices.filter((s) => !keep.includes(s))) {
        for (const p of [s.base, ...s.logs].filter((p) => p && this.disk.has(p))) {
          this.unlink(p);
          (parts[this.partPath(g.part)] ||= []).push(p.split("/").pop());
          total++;
        }
      }
      g.slices = keep.length ? g.slices.map((s) => (keep.includes(s) ? s : { ...s, cleaned: true })) : g.slices;
      if (!keep.length) this.groups.delete(g.fileId);
    }
    this.complete(t, "clean", { startCleanTime: t, totalFilesDeleted: total, earliestCommitToRetain: up, partitionMetadata: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, { partitionPath: k, policy: "KEEP_LATEST_COMMITS", deletePathPatterns: v, successDeleteFiles: v, failedDeleteFiles: [], isPartitionDeleted: false }])), version: 2 });
    return { note: `The cleaner deleted ${total} file${total === 1 ? "" : "s"} from older file slices and recorded a .clean instant. Here it keeps only the latest slice (hoodie.clean.commits.retained=1); the default keeps 10 commits. Time travel before the kept commit now fails.` };
  }
  status(f) {
    if (f.kind === "base" || f.kind === "log") return this.scanFiles().includes(f.path) ? "live" : "old";
    if (f.kind === "requested" || f.kind === "inflight" || f.kind === "house") return "house";
    return "meta";
  }
  versions() {
    return this.timeline.filter((i) => i.action !== "clean" && i.action !== "rollback").map((i) => ({ id: i.t, label: i.t.slice(8, 14), op: i.action }));
  }
  properties() {
    return [
      `#Updated at ${iso(this.clock)}, hudi_version=1.2.1`,
      "hoodie.table.name=orders",
      `hoodie.table.type=${this.mode === "mor" ? "MERGE_ON_READ" : "COPY_ON_WRITE"}`,
      "hoodie.table.version=9",
      "hoodie.table.recordkey.fields=order_id",
      `hoodie.table.partition.fields=${this.partField}`,
      "hoodie.record.merge.mode=COMMIT_TIME_ORDERING",
      "hoodie.table.base.file.format=PARQUET",
      "hoodie.table.keygenerator.type=SIMPLE",
      "hoodie.datasource.write.hive_style_partitioning=true",
      "hoodie.populate.meta.fields=true",
      "hoodie.table.metadata.partitions=column_stats,files,partition_stats",
      "hoodie.timeline.layout.version=2",
      "hoodie.timeline.path=timeline",
      "hoodie.timeline.history.path=history",
    ].join("\n");
  }
}

const CLASSES = { delta: Delta, iceberg: Iceberg, hudi: Hudi };
export function createTable(format, mode = "cow", opts = {}) {
  return new CLASSES[format](mode, opts);
}

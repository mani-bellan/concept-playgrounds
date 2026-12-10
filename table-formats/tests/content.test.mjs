// Content checks: the simulator writes what Delta, Iceberg, and Hudi really write, every format
// returns the same rows for the same operations, every incident starts broken and has exactly the
// fix its text describes, and the course links real incidents and labs.
// Run with: node --test tests/
// The expected names and values below come from tables written by delta-spark 4.3.1,
// Iceberg 1.12.0 on Spark 4.1.1, pyiceberg 0.12.0, and Hudi 1.2.1 (see the labs, which check
// the same things against the real libraries).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createTable, FORMATS, SEED_ROWS, z85uuid } from "../src/formats.js";
import { explain } from "../src/explain.js";
import { plan } from "../src/query.js";
import { createLane, runBatch } from "../src/compare.js";
import { recommend } from "../src/guide.js";
import { readerCount, vacuumKeeps, conflicts, renameResult, compactionRun, dayCost } from "../src/incidents.js";
import { incidents, warmup, glossary, guide } from "../src/data.js";
import { chapters } from "../src/chapters.js";
import { labs } from "../src/labs-data.js";
import { MAX_SCORE, BADGES, incidentPoints } from "../src/progress.js";
import { rounds, makeRound, dailyRound, dayNumber, grade, shareText, OPS } from "../src/puzzle.js";
import { playWeek, BUDGET } from "../src/tycoon.js";
import { flow, FLOW_OPS } from "../src/flows.js";

const byId = Object.fromEntries(incidents.map((c) => [c.id, c]));
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const MODES = ["cow", "mor"];
const ids = (t) => t.rows().map((r) => r.order_id);

test("Delta deletion vector ids are Z85-encoded UUIDs, as delta-spark writes them", () => {
  // From real tables: deletion_vector_<uuid>.bin and the pathOrInlineDv in its add action.
  assert.equal(z85uuid("8cf16f2e-6e94-4b9d-b198-0448830d1775"), "Jpy*szJ)!+V6UU+GaeSt");
  assert.equal(z85uuid("f2c96051-467d-43e7-a6a4-5e2530393fe7"), "]2UopmTWU!RLEJAfGzwX");
});

// A tiny reference model of the orders table: what any correct format must return.
function reference(op, rows) {
  const m = new Map(rows.map((r) => [r.order_id, { ...r }]));
  if (op.type === "insert") for (const r of op.rows) m.set(r.order_id, { ...r });
  if (op.type === "update") Object.assign(m.get(op.id), op.set);
  if (op.type === "delete") m.delete(op.id);
  if (op.type === "merge") for (const r of op.rows) m.set(r.order_id, { ...m.get(r.order_id), ...r });
  if (op.type === "addColumn") for (const r of m.values()) r[op.name] ??= null;
  return [...m.values()];
}

function randomOps(seed, n) {
  let s = seed;
  const rnd = (k) => ((s = (s * 1103515245 + 12345) % 2 ** 31), s % k);
  const live = new Set(SEED_ROWS.map((r) => r.order_id));
  let next = 1100;
  let tip = false;
  const ops = [];
  for (let i = 0; i < n; i++) {
    const pick = [...live];
    const day = `2026-12-0${1 + rnd(4)}`;
    const kind = ["insert", "update", "update", "delete", "merge", "compact", "cleanup", "addColumn", "repartition"][rnd(9)];
    if (kind === "insert") {
      const id = `o-${next++}`;
      live.add(id);
      ops.push({ type: "insert", rows: [{ order_id: id, customer: "mei", amount: 10 + i, status: "placed", order_date: day, ...(tip ? { tip: null } : {}) }] });
    } else if ((kind === "update" || kind === "delete") && pick.length > 1) {
      const id = pick[rnd(pick.length)];
      if (kind === "delete") live.delete(id);
      ops.push(kind === "update" ? { type: "update", id, set: { status: ["paid", "delivered", "refunded"][rnd(3)], amount: 50 + i } } : { type: "delete", id });
    } else if (kind === "merge" && pick.length) {
      const id = `o-${next++}`;
      live.add(id);
      const old = pick[rnd(pick.length)];
      ops.push({ type: "merge", rows: [{ order_id: old, status: "delivered" }, { order_id: id, customer: "ana", amount: 99, status: "placed", order_date: day, ...(tip ? { tip: null } : {}) }] });
    } else if (kind === "addColumn" && !tip) {
      tip = true;
      ops.push({ type: "addColumn", name: "tip" });
    } else if (kind === "compact" || kind === "cleanup") ops.push({ type: kind });
    else if (kind === "repartition" && !ops.some((o) => o.type === "repartition")) ops.push({ type: "repartition" });
  }
  return ops;
}

test("every format and write mode returns the same rows as a reference model, for random operation sequences", () => {
  for (let seed = 1; seed <= 25; seed++) {
    const ops = randomOps(seed, 30);
    for (const f of FORMATS)
      for (const mode of MODES) {
        const t = createTable(f, mode);
        let want = SEED_ROWS.map((r) => ({ ...r }));
        for (const [i, op] of ops.entries()) {
          const r = t.apply(op);
          assert.ok(r.ok, `${f} ${mode} seed ${seed} op ${i} ${op.type}: ${r.error}`);
          want = reference(op, want);
          const got = t.rows();
          const exp = want.map((x) => t.shape(x)).sort((a, b) => (a.order_id < b.order_id ? -1 : 1));
          assert.deepEqual(got, exp, `${f} ${mode} seed ${seed} after op ${i} (${op.type})`);
        }
      }
  }
});

test("time travel reads each earlier version exactly as it was", () => {
  for (const f of FORMATS)
    for (const mode of MODES) {
      const t = createTable(f, mode);
      const seen = [ids(t)];
      t.apply({ type: "delete", id: "o-1005" });
      seen.push(ids(t));
      t.apply({ type: "insert", rows: [{ order_id: "o-1007", customer: "ana", amount: 120, status: "placed", order_date: "2026-12-03" }] });
      seen.push(ids(t));
      const vs = t.versions();
      const last = vs.slice(-3);
      assert.deepEqual(last.map((v) => t.read(v.id).map((r) => r.order_id).sort()), seen, `${f} ${mode}`);
    }
});

test("rollback undoes the last write in every format", () => {
  for (const f of FORMATS)
    for (const mode of MODES) {
      const t = createTable(f, mode);
      t.apply({ type: "update", id: "o-1002", set: { status: "delivered" } });
      const before = t.rows();
      t.apply({ type: "delete", id: "o-1003" });
      assert.ok(t.apply({ type: "rollback" }).ok, `${f} ${mode}`);
      assert.deepEqual(t.rows(), before, `${f} ${mode}`);
    }
});

test("cleanup breaks time travel to versions whose files it deleted, with each format's real error", () => {
  const errors = { delta: /FILE_NOT_EXIST|does not exist/i, iceberg: /Snapshot not found|Cannot find snapshot/i, hudi: /Cleaner cleaned up the timestamp of interest/ };
  for (const f of FORMATS) {
    const t = createTable(f, "cow");
    const first = t.versions()[0].id;
    for (let i = 0; i < 3; i++) t.apply({ type: "update", id: "o-1002", set: { amount: 300 + i } });
    t.apply({ type: "cleanup" });
    assert.throws(() => t.read(first), errors[f], f);
  }
});

test("Delta: file names, first commit, deletion vectors, and checkpoints match delta-spark", () => {
  const t = createTable("delta", "mor");
  const actions = (path) => explain(t, path).blocks.filter((b) => b.code).map((b) => JSON.parse(b.code));
  const first = actions("_delta_log/00000000000000000000.json");
  assert.deepEqual(first.map((a) => Object.keys(a)[0]), ["commitInfo", "metaData", "protocol", "add", "add"], "the order delta-spark writes them");
  const proto = first.find((a) => a.protocol).protocol;
  assert.deepEqual([proto.minReaderVersion, proto.minWriterVersion, proto.readerFeatures], [3, 7, ["deletionVectors"]]);
  t.apply({ type: "update", id: "o-1002", set: { status: "delivered" } });
  for (let i = 0; i < 9; i++) t.apply({ type: "update", id: "o-1004", set: { amount: i } });
  const paths = t.listing().map((x) => x.path);
  const data = new RegExp(`^order_date=2026-12-0\\d/part-00000-${UUID}\\.c000\\.snappy\\.parquet$`);
  for (const p of paths) assert.match(p, new RegExp(`^(_delta_log/(\\d{20}\\.(json|crc|checkpoint\\.parquet)|_last_checkpoint)|deletion_vector_${UUID}\\.bin|${data.source.slice(1, -1)})$`), p);
  assert.ok(paths.includes("_delta_log/00000000000000000010.checkpoint.parquet"), "a checkpoint every 10 commits");
  assert.ok(!paths.some((p) => /0000000000000000000[1-9]\.checkpoint/.test(p)));
  const commit1 = actions("_delta_log/00000000000000000001.json");
  const withDv = commit1.find((a) => a.add?.deletionVector).add.deletionVector;
  assert.equal(withDv.storageType, "u");
  const bins = paths.filter((p) => p.startsWith("deletion_vector_")).map((p) => z85uuid(p.slice(16, 52)));
  assert.ok(bins.includes(withDv.pathOrInlineDv.slice(-20)), "the DV descriptor names its .bin file by the file's Z85 id");
});

test("Delta: OPTIMIZE with nothing to do writes no commit; VACUUM writes start and end commits", () => {
  const t = createTable("delta", "cow");
  const n = t.versions().length;
  assert.equal(t.apply({ type: "compact" }).noop, true);
  assert.equal(t.versions().length, n);
  t.apply({ type: "update", id: "o-1002", set: { status: "paid" } });
  const before = t.versions().length;
  t.apply({ type: "cleanup" });
  const ops = t.versions().slice(before).map((v) => v.op ?? v.label ?? "");
  assert.equal(t.versions().length, before + 2, `VACUUM START and VACUUM END: ${ops}`);
  assert.ok(t.listing().some((x) => x.path === "_delta_log/_last_vacuum_info"));
});

test("Iceberg: catalog, metadata.json, manifest lists, manifests, data, and delete files are named as Iceberg writes them", () => {
  const t = createTable("iceberg", "mor");
  t.apply({ type: "update", id: "o-1002", set: { status: "delivered" } });
  t.apply({ type: "repartition" });
  t.apply({ type: "insert", rows: [{ order_id: "o-1007", customer: "ana", amount: 120, status: "placed", order_date: "2026-12-03" }] });
  const res = [
    /^metadata\/\d{5}-UUID\.metadata\.json$/,
    /^metadata\/snap-\d+-1-UUID\.avro$/,
    /^metadata\/UUID-m\d+\.avro$/,
    /^data\/order_date=2026-12-0\d\/\d{5}-\d+-UUID(-0)?-\d{5}(-deletes)?\.parquet$/,
    /^data\/order_date_month=2026-12\/\d{5}-\d+-UUID-0-\d{5}\.parquet$/,
  ].map((r) => new RegExp(r.source.replaceAll("UUID", UUID)));
  for (const { path } of t.listing()) if (path !== "catalog") assert.ok(res.some((r) => r.test(path)), path);
  assert.ok(t.listing().some((x) => x.path.endsWith("-deletes.parquet")), "merge-on-read wrote a position delete file");
  const meta = JSON.parse(explain(t, "catalog").blocks[0].code);
  assert.match(meta.metadata_location, /metadata\/\d{5}-.*\.metadata\.json$/, "the catalog points at the newest metadata.json");
  const newest = t.listing().filter((x) => x.path.endsWith(".metadata.json")).map((x) => x.path).sort().at(-1);
  assert.ok(meta.metadata_location.endsWith(newest));
});

test("Iceberg: partition evolution rewrites nothing, and rollback writes only a metadata.json", () => {
  const t = createTable("iceberg", "cow");
  const before = t.listing().filter((x) => x.kind === "data").map((x) => x.path);
  const r = t.apply({ type: "repartition" });
  assert.deepEqual(r.written.filter((p) => p.endsWith(".parquet")), [], "no data files written");
  assert.deepEqual(r.deleted, []);
  assert.deepEqual(t.listing().filter((x) => x.kind === "data").map((x) => x.path), before);
  t.apply({ type: "update", id: "o-1002", set: { status: "paid" } });
  const back = t.apply({ type: "rollback" });
  assert.equal(back.written.length, 1);
  assert.match(back.written[0], /\.metadata\.json$/);
});

test("Hudi: timeline instants, base files, and log files are named as Hudi 1.2.1 writes them", () => {
  for (const mode of MODES) {
    const t = createTable("hudi", mode);
    t.apply({ type: "update", id: "o-1002", set: { status: "delivered" } });
    t.apply({ type: "delete", id: "o-1005" });
    const action = mode === "mor" ? "deltacommit" : "commit";
    const paths = t.listing().map((x) => x.path);
    const timeline = paths.filter((p) => p.startsWith(".hoodie/timeline/"));
    for (const p of timeline) assert.match(p, new RegExp(`^\\.hoodie/timeline/\\d{17}(\\.${action}\\.(requested|inflight)|_\\d{17}\\.${action})$`), p);
    assert.equal(timeline.filter((p) => /_\d{17}\./.test(p)).length, 3, `${mode}: three completed instants`);
    const base = new RegExp(`^order_date=2026-12-0\\d/${UUID}-0_\\d+-\\d+-\\d+_\\d{17}\\.parquet$`);
    const log = new RegExp(`^order_date=2026-12-0\\d/\\.${UUID}-0_\\d{17}\\.log\\.1_\\d+-\\d+-\\d+$`);
    for (const p of paths.filter((p) => p.startsWith("order_date="))) assert.ok(base.test(p) || log.test(p) || p.endsWith("/.hoodie_partition_metadata"), p);
    assert.equal(paths.some((p) => log.test(p)), mode === "mor", `${mode}: log files only in merge-on-read`);
  }
});

test("Hudi: log records name their file group, and merge-on-read compacts inline on the 5th deltacommit", () => {
  const t = createTable("hudi", "mor");
  for (let i = 0; i < 3; i++) t.apply({ type: "update", id: "o-1002", set: { amount: 200 + i } });
  const logPath = t.listing().find((x) => x.kind === "log").path;
  const rec = t.reg.get(logPath).records.upserts[0];
  assert.equal(rec._hoodie_file_name, t.reg.get(logPath).fileId, "HoodieAppendHandle sets _hoodie_file_name to the fileId");
  assert.ok(!t.listing().some((x) => x.path.endsWith(".compaction.requested")), "4 deltacommits: no compaction yet");
  const r = t.apply({ type: "update", id: "o-1002", set: { amount: 299 } });
  assert.ok(r.written.some((p) => p.endsWith(".compaction.requested")), "the 5th deltacommit triggers compaction");
  assert.ok(r.written.some((p) => /_\d{17}\.commit$/.test(p)), "compaction completes as a commit");
  assert.equal(t.stats().readerFiles, 2, "one base file per file group again");
  const never = createTable("hudi", "mor", { compactEvery: 0 });
  for (let i = 0; i < 8; i++) never.apply({ type: "update", id: "o-1002", set: { amount: i } });
  assert.ok(!never.listing().some((x) => x.path.includes("compaction")));
});

test("Hudi: changing the partition field recreates the table, and rollback fails after a clean", () => {
  const t = createTable("hudi", "cow");
  const r = t.apply({ type: "repartition" });
  assert.match(r.note, /Config conflict/);
  assert.equal(t.versions().length, 1, "the timeline starts over");
  const u = createTable("hudi", "cow");
  for (let i = 0; i < 3; i++) u.apply({ type: "update", id: "o-1002", set: { amount: i } });
  u.apply({ type: "cleanup" });
  assert.equal(u.apply({ type: "rollback" }).ok, false);
});

test("copy-on-write rewrites more and merge-on-read makes readers open more, in every format", () => {
  for (const f of FORMATS) {
    const lane = (mode) => {
      const t = createLane(f, mode, { compactEvery: 0 });
      for (let i = 0; i < 4; i++) runBatch(t, i);
      return { written: t.totals.dataBytesWritten - 100 * 5e6, reader: t.stats().readerFiles, rewritten: t.totals.rewritten }; // minus the 500 MB table we start with
    };
    const cow = lane("cow");
    const mor = lane("mor");
    assert.ok(cow.written > 10 * mor.written, `${f}: ${cow.written} vs ${mor.written}`);
    assert.ok(mor.reader > cow.reader, `${f}: ${mor.reader} vs ${cow.reader}`);
    assert.equal(mor.rewritten, 0, f);
  }
});

test("follow one query: partition pruning and stats skip files, and merge-on-read opens change files too", () => {
  for (const f of FORMATS) {
    const t = createTable(f, "mor");
    t.apply({ type: "update", id: "o-1004", set: { status: "paid" } });
    const steps = plan(t, { date: "2026-12-02", id: "o-1004" });
    const opened = steps.flatMap((s) => s.open).filter((p) => !/^(_delta_log|metadata|\.hoodie|catalog)/.test(p));
    const skipped = steps.flatMap((s) => s.skip ?? []);
    assert.ok(skipped.some((p) => p.includes("2026-12-01")), `${f} skips the Dec 1 partition`);
    assert.ok(opened.every((p) => p.includes("2026-12-02") || p.startsWith("deletion_vector_")), `${f} opens only Dec 2 files: ${opened}`);
    assert.ok(opened.length >= 2 && opened.length <= 3, `${f} opens a data file and its change files: ${opened}`);
  }
});

test("01: a folder reader double counts during the overwrite; a table reader never does", () => {
  const c = byId["01"];
  const want = c.files * c.rowsPerFile;
  assert.equal(readerCount({ storage: "folder", wrote: c.crashAfter, files: c.files, rowsPerFile: c.rowsPerFile }), want + c.crashAfter * c.rowsPerFile);
  for (let w = 0; w <= c.files; w++) assert.equal(readerCount({ storage: "table", wrote: w, files: c.files, rowsPerFile: c.rowsPerFile }), want);
  assert.match(c.story, new RegExp(`${(c.crashAfter / c.files) * 100}% too high`), "the story's number matches the model");
});

test("02: micro-batches make one tiny file per commit; OPTIMIZE brings today back to one file", () => {
  const today = "2026-12-04";
  const t = createTable("delta", "cow");
  for (let i = 0; i < byId["02"].batches; i++) t.apply({ type: "insert", rows: [{ order_id: `o-${1100 + i}`, customer: "mei", amount: 50, status: "placed", order_date: today }] });
  const live = () => [...t.snapshot().values()].filter((a) => a.partitionValues.order_date === today).length;
  assert.equal(live(), byId["02"].batches);
  t.apply({ type: "cleanup" });
  assert.equal(live(), byId["02"].batches, "VACUUM merges nothing");
  t.apply({ type: "compact" });
  assert.equal(live(), 1);
});

test("03: the default 7-day retention loses version 3; 30 days keeps it; 0 hours keeps only the current version", () => {
  const c = byId["03"];
  const keeps = (r) => vacuumKeeps({ versionDays: c.versionDays, today: c.today, retentionDays: r });
  assert.equal(keeps(7)[c.need], false);
  assert.equal(keeps(30)[c.need], true);
  assert.deepEqual(keeps(0), c.versionDays.map((_, k) => k === c.versionDays.length - 1));
  assert.match(c.story, new RegExp(`version ${c.need}`));
  assert.match(c.story, new RegExp(`<b>${c.today - c.versionDays[c.need]}</b> days ago`));
});

test("04: a MERGE that doesn't name its partition conflicts; naming it avoids the conflict; a real overlap still conflicts", () => {
  assert.equal(conflicts({ aChanged: ["2026-12-01"], bReads: "all" }), true);
  assert.equal(conflicts({ aChanged: ["2026-12-01"], bReads: ["2026-12-02"] }), false);
  assert.equal(conflicts({ aChanged: ["2026-12-01"], bReads: ["2026-12-01", "2026-12-02"] }), true);
});

test("05: only Iceberg partition evolution changes the spec without rewriting rows", () => {
  const t = createTable("iceberg", "cow");
  const r = t.apply({ type: "repartition" });
  assert.equal(r.rowsWritten, 0);
  for (const f of ["delta", "hudi"]) assert.ok(createTable(f, "cow").apply({ type: "repartition" }).rowsWritten >= SEED_ROWS.length, f);
});

test("06: renaming by name loses old values; Iceberg's field ids keep them; Delta needs column mapping", () => {
  const c = byId["06"];
  const old = c.rows.filter((r) => r.file === "old").length;
  assert.equal(renameResult("hive", c.rows).rows.filter((r) => r.total == null).length, old);
  assert.ok(renameResult("iceberg", c.rows).rows.every((r) => r.total != null));
  assert.match(renameResult("delta", c.rows).error, /column mapping/);
  assert.match(renameResult("deltaMapping", c.rows).warning, /minReaderVersion 2, minWriterVersion 5/);
});

test("07: never compacting piles up files; every deltacommit writes like copy-on-write; every 5 is the fix", () => {
  const c = byId["07"];
  const run = Object.fromEntries(c.options.map((o) => [o.id, compactionRun(c.hours, o.every)]));
  assert.ok(run.off.reader > 6 * 4 && run.off.behind === c.hours);
  assert.ok(run.every1.written > 3 * run.every5.written);
  assert.ok(run.every5.reader <= 4 * 6 && run.every5.behind <= 5);
  assert.equal(c.goal, "every5");
  assert.equal(c.options.find((o) => o.id === "every5").every, 5, "the Hudi default");
});

test("08: merge-on-read suits the CDC table and copy-on-write suits the dashboard table", () => {
  const c = byId["08"];
  for (const tb of c.tables) {
    const cow = dayCost(tb, "cow");
    const mor = dayCost(tb, "mor");
    const cost = (k) => k.written / 1e6 + k.opened * 5; // a file open costs about as much as writing 5 MB
    assert.equal(cost(mor) < cost(cow) ? "mor" : "cow", c.answerKey[tb.id], tb.name);
  }
  assert.notDeepEqual(c.start, c.answerKey);
});

test("the guide recommends Hudi for CDC, Delta for Databricks, and Iceberg for many engines", () => {
  const pick = (labels) => recommend(guide.questions.map((q, i) => q.options.findIndex((o) => o.label.startsWith(labels[i])))).best;
  assert.equal(pick(["Frequent upserts", "Spark and Flink", "AWS", "Yes", "Rarely"]), "hudi");
  assert.equal(pick(["Appends", "Mostly Spark", "Databricks", "No", "Rarely"]), "delta");
  assert.equal(pick(["Appends", "Many", "Next to Snowflake", "No", "Often"]), "iceberg");
  const interop = JSON.stringify(guide.interop);
  assert.match(interop, /UniForm/);
  assert.match(interop, /XTable/);
});

test("every incident has a valid guess, a hint, a fix in code, and a win; the glossary maps all three formats", () => {
  for (const c of incidents) {
    assert.ok(c.guess.answer < c.guess.options.length, c.id);
    assert.ok(c.hint && c.win && c.code, c.id);
  }
  assert.ok(warmup.guess.answer < warmup.guess.options.length);
  assert.equal(glossary.length, 14, "the home page says 14 ideas");
  for (const g of glossary) assert.ok(g.length === 5 && g.every(Boolean), g[0]);
  const [, delta, iceberg, hudi] = glossary[0];
  assert.ok(delta.startsWith("Commit") && iceberg.startsWith("Snapshot") && hudi.startsWith("Instant"), "Delta commit = Iceberg snapshot = Hudi instant");
});

test("chapters cover every incident once, link labs 0-4, and quizzes and readings are valid", () => {
  const linked = chapters.flatMap((c) => c.incidents);
  assert.deepEqual([...linked].sort(), incidents.map((c) => c.id).sort());
  for (const c of incidents) assert.ok(chapters[c.chapter - 1].incidents.includes(c.id), `incident ${c.id} chapter`);
  assert.deepEqual(chapters.map((c) => c.lab), labs.map((l) => l.id));
  for (const ch of chapters) {
    assert.equal(ch.quiz.length, 2, ch.title);
    for (const q of ch.quiz) assert.ok(q.answer < q.options.length, ch.title);
    assert.ok(ch.read[1].startsWith("https://") && ch.read[3] > 0, ch.title);
  }
});

test("lab codes match what labs/check.py prints, and every lab file exists", () => {
  const check = readFileSync(new URL("../labs/check.py", import.meta.url), "utf8");
  for (const l of labs) {
    assert.ok(check.includes(`("${l.file}", "${l.title}", "${l.code}")`), `check.py prints ${l.code} for ${l.file}`);
    assert.ok(readFileSync(new URL(`../labs/${l.file}`, import.meta.url), "utf8").includes("TODO"), `${l.file} has TODOs`);
    assert.ok(!readFileSync(new URL(`../labs/solutions/${l.file}`, import.meta.url), "utf8").includes("TODO"), `solution for ${l.file}`);
  }
});

test("Name that commit: rounds come from the simulator, cover every operation, and clue 3 never names the operation", () => {
  const list = rounds();
  const where = { delta: /^_delta_log\/|\.parquet$|^deletion_vector_[0-9a-f-]+\.bin$/, iceberg: /^metadata\/|^data\//, hudi: /^\.hoodie\/|^order_(date|month)=/ };
  for (const [f, m, o] of list) {
    const r = makeRound(f, m, o);
    assert.ok(r.written.length, `${f} ${m} ${o} writes something`);
    for (const file of [...r.written, ...r.deleted]) assert.match(file.path, where[f], `${f} ${o}: ${file.path}`);
    assert.ok(!r.metrics.some(([k]) => /operation/i.test(k)), `${f} ${o}: clue 3 hides the operation`);
  }
  for (const f of FORMATS) for (const [o] of OPS) assert.ok(list.some((x) => x[0] === f && x[2] === o), `${f} has a ${o} round`);
  // Hudi copy-on-write has nothing to cluster in this table, so that round is skipped.
  assert.equal(makeRound("hudi", "cow", "compact"), null);
  // The real files decide the clues: a merge-on-read delete writes a deletion vector, a delete file, or a log file.
  assert.ok(makeRound("delta", "mor", "delete").written.some((x) => x.tag === "DV"));
  assert.ok(makeRound("iceberg", "mor", "delete").written.some((x) => x.tag === "DEL"));
  assert.ok(makeRound("hudi", "mor", "delete").written.some((x) => x.tag === "LOG"));
  assert.match(makeRound("delta", "cow", "update").opField, /"UPDATE"/);
  assert.match(makeRound("hudi", "mor", "compact").opField, /^commit · operationType: "COMPACT"/);
});

test("Name that commit: daily numbering, grading, and the share grid", () => {
  assert.equal(dayNumber(new Date(2026, 11, 1, 23, 59)), 1);
  assert.equal(dayNumber(new Date(2026, 11, 4, 0, 1)), 4);
  assert.equal(dayNumber(new Date(2027, 0, 1)), 32);
  const days = Array.from({ length: rounds().length }, (_, i) => dailyRound(i + 1));
  assert.equal(new Set(days.map((r) => `${r.format}${r.mode}${r.op}`)).size, rounds().length, "no repeats within one cycle");
  assert.deepEqual(dailyRound(rounds().length + 3).written, dailyRound(3).written);
  const del = makeRound("delta", "mor", "delete");
  assert.equal(del.modeMatters, true);
  assert.deepEqual(grade({ format: "delta", op: "update", mode: "cow" }, del), { format: "hit", op: "close", mode: "miss", win: false });
  assert.deepEqual(grade({ format: "hudi", op: "compact", mode: "mor" }, del), { format: "miss", op: "miss", mode: "hit", win: false });
  assert.equal(grade({ format: "delta", op: "delete", mode: "mor" }, del).win, true);
  // Adding a column writes the same files in both modes, so either mode is right.
  const add = makeRound("iceberg", "cow", "addColumn");
  assert.equal(add.modeMatters, false);
  assert.equal(grade({ format: "iceberg", op: "addColumn", mode: "mor" }, add).win, true);
  const g = [grade({ format: "delta", op: "update", mode: "cow" }, del), grade({ format: "delta", op: "delete", mode: "mor" }, del)];
  assert.equal(shareText("#4", g), "Table Format X-Ray · Name that commit #4 · 2/4\n🟩🟨⬜\n🟩🟩🟩");
  assert.equal(shareText("#4", g, true), "Table Format X-Ray · Name that commit #4 · 2/4 · with the folder key\n🔑🟨⬜\n🔑🟩🟩");
});

test("Lake tycoon: copy-on-write blows the budget, uncompacted merge-on-read is slow, cleanup before the audit fails it", () => {
  const plan = (compact, cleanup) => (day) => ({ compact, cleanup: cleanup(day) });
  for (const f of FORMATS) {
    const cow = playWeek(f, "cow", plan("off", () => false));
    assert.ok(cow.total > BUDGET && cow.breaches === 0 && cow.audit.ok, `${f} copy-on-write`);
    const lazy = playWeek(f, "mor", plan("off", () => false));
    assert.ok(lazy.breaches >= 5 && lazy.total < cow.total, `${f} merge-on-read without compaction`);
    const tidy = playWeek(f, "mor", plan("every5", () => true));
    assert.ok(!tidy.audit.ok && tidy.breaches === 0, `${f}: nightly cleanup deletes Tuesday's files`);
    const best = playWeek(f, "mor", plan("every5", (d) => d !== 2 && d !== 3));
    assert.deepEqual(best.stars, [true, true, true], `${f}: compact every 5 batches, skip cleanup Wednesday and Thursday`);
  }
  // A nightly compaction can't keep up with Thursday's flash sale in Iceberg, whose readers also open delete files.
  assert.equal(playWeek("iceberg", "mor", plan("nightly", () => false)).g.ledger[3].slaOk, false);
});

test("write flows: every file a write produces appears in exactly one step, ending in the format's one commit point", () => {
  for (const f of FORMATS)
    for (const m of ["cow", "mor"])
      for (const o of Object.keys(FLOW_OPS)) {
        const { t, steps } = flow(f, m, o);
        const ref = createTable(f, m);
        const written = ref.apply(FLOW_OPS[o].op).written;
        const shown = steps.flatMap((s) => s.writes ?? []).map((x) => x.path).filter((p) => p !== "catalog");
        assert.deepEqual([...shown].sort(), [...written].sort(), `${f} ${m} ${o}: files`);
        assert.deepEqual(steps.map((s) => !!s.commit), steps.map((_, i) => i === steps.length - 1), `${f} ${m} ${o}: the last step commits`);
        const last = steps.at(-1).writes.map((x) => x.path);
        if (f === "delta") assert.ok(last.includes(`_delta_log/${String(t.log.length - 1).padStart(20, "0")}.json`));
        if (f === "iceberg") assert.deepEqual(last, ["catalog"]);
        if (f === "hudi") assert.match(last[0], new RegExp(`^\\.hoodie/timeline/\\d{17}_\\d{17}\\.${m === "mor" ? "deltacommit" : "commit"}$`));
        // Updates and deletes start by finding the data file that holds the row.
        if (o !== "insert") {
          const holder = steps[0].reads.at(-1).path;
          assert.ok(ref.reg.get(holder).rows.some((r) => r.order_id === FLOW_OPS[o].row), `${f} ${m} ${o}: reads the file holding the row`);
        }
        const tags = steps.flatMap((s) => s.writes ?? []).map((x) => x.tag);
        const side = { delta: "DV", iceberg: "DEL", hudi: "LOG" }[f];
        assert.equal(tags.includes(side), m === "mor" && o !== "insert", `${f} ${m} ${o}: ${side} only for merge-on-read changes`);
      }
});

test("scoring", () => {
  assert.equal(incidentPoints(true, 0), 3);
  assert.equal(incidentPoints(false, 0), 1);
  assert.equal(incidentPoints(true, 5), 1);
  assert.equal(MAX_SCORE, 8 * 3 + 10 + 5 * 3);
  assert.equal(BADGES.length, 13);
});

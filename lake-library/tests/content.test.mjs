// Content checks: the catalog model behaves like a real catalog (compare-and-swap commits, scoped
// expiring passes, branches as pointers), the scenes are drawn from that model, every line has a story and a real-names version, and every
// image the pages load exists.
// Run with: node --test lake-library/tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { createCatalog, loadTable, commit, twoWriters, stacks, requestPass, openFile, PASS_SECONDS, annex } from "../src/catalog.js";
import { rooms, ORDER, scenes, labels, card, catalogs, stacksCopy, legend, vaultSteps, annexSteps, readingSteps, engines } from "../src/data.js";

const root = new URL("..", import.meta.url);

test("a commit on a stale base is rejected and changes nothing", () => {
  const cat = createCatalog();
  assert.equal(commit(cat, "sales.orders", { base: 42, add: ["x.parquet"] }).version, 43);
  const before = loadTable(cat, "sales.orders");
  assert.deepEqual(commit(cat, "sales.orders", { base: 42, add: ["y.parquet"] }), { ok: false, status: 409, current: 43 });
  assert.deepEqual(loadTable(cat, "sales.orders"), before);
});

test("two writers from edition 42: the first lands as 43, the second gets 409, its retry lands as 44 with both changes", () => {
  const w = twoWriters();
  assert.equal(w.flink.version, 43);
  assert.equal(w.spark.status, 409);
  assert.equal(w.retryBase, 43);
  assert.equal(w.retry.version, 44);
  assert.ok(w.final.files.includes("dec04/00000-f1.parquet") && w.final.files.includes("dec02/00003-s1.parquet"));
  assert.equal(w.final.metadataLocation, "s3://lake/sales/orders/metadata/00044-1e9a.metadata.json");
});

test("the two-writers scene shows the pointer move only on an accepted commit", () => {
  const steps = scenes.write.steps;
  assert.deepEqual(steps.map((s) => s.cur), [42, 42, 43, 43, 44]);
  assert.deepEqual(steps.map((s) => s.stampR ?? null), [null, null, null, 409, 200]);
  const accepted = (s) => [s.stampL, s.stampR].filter((x) => x === 200).length;
  for (let i = 1; i < steps.length; i++) {
    assert.equal(steps[i].cur !== steps[i - 1].cur, accepted(steps[i]) > accepted(steps[i - 1]), `step ${i + 1}`);
  }
});

test("the Stacks answer is what the current edition lists, not what the folder holds", () => {
  const files = stacks();
  assert.equal(files.length, 6);
  const current = files.filter((f) => f.kind === "current").map((f) => f.file);
  assert.deepEqual(current.sort(), [...loadTable(createCatalog(), "sales.orders").files].sort());
  assert.equal(stacksCopy.answer, current.length);
  assert.ok(stacksCopy.options.includes(files.length), "the tempting wrong answer is the folder count");
  assert.equal(files.find((f) => f.file === "dec03/00007-f9.parquet").kind, "orphan");
  assert.equal(files.find((f) => f.file === "dec02/00000-c3.parquet").kind, "old");
});

test("a pass opens only its table's folder, only until it expires, and only for someone with a grant", () => {
  const pass = requestPass("etl-spark", "sales.orders", 100);
  assert.equal(openFile(pass, "s3://lake/sales/orders/data/a.parquet", 100), "ok");
  assert.equal(openFile(pass, "s3://lake/sales/orders_archive/a.parquet", 100), "denied", "a prefix match must stop at the folder boundary");
  assert.equal(openFile(pass, "s3://lake/hr/salaries/data/a.parquet", 100), "denied");
  assert.equal(openFile(pass, "s3://lake/sales/orders/data/a.parquet", 100 + PASS_SECONDS - 1), "ok");
  assert.equal(openFile(pass, "s3://lake/sales/orders/data/a.parquet", 100 + PASS_SECONDS), "expired");
  assert.deepEqual(requestPass("bi-duckdb", "hr.salaries"), { ok: false, status: 403 });
  assert.equal(openFile("bucket-keys", "s3://lake/hr/salaries/data/a.parquet"), "ok", "static keys bypass the catalog");
});

test("a branch is a second pointer: writing to it leaves main alone, and fast-forward works only if main hasn't moved", () => {
  const { states, publish, refused } = annex();
  const byLabel = Object.fromEntries(states.map((s) => [s.label, s]));
  assert.deepEqual(byLabel.branch.snapshots, [7741], "creating a branch adds no snapshot");
  assert.deepEqual(byLabel.write.refs, { main: 7741, audit: 8120 });
  assert.deepEqual(publish, { ok: true, snapshot: 8120 });
  assert.equal(byLabel.tag.refs["eoy-2026"], 8120);
  assert.deepEqual(refused, { ok: false, status: 409 });
});

test("the Vault and Annex scenes show what the model does", () => {
  assert.deepEqual(vaultSteps.map((s) => Object.values(s.gates).at(-1)), ["ok", "denied", "no-pass", "expired", "ok"]);
  for (const st of annexSteps) assert.equal(st.reader, st.state.refs.main, "the reader always sees main");
  assert.equal(readingSteps.at(-1).slip.split("\n").filter((l) => l.startsWith("s3://")).length, 6);
});

const isPair = (v) => Array.isArray(v) && v.length === 2 && v.every((x) => (typeof x === "string" && x.trim()) || typeof x === "function" || Array.isArray(x));

test("every label has a story and a real-names version", () => {
  for (const id of ORDER) for (const key of ["name", "sub"]) assert.ok(isPair(rooms[id][key]), `${id}.${key}`);
  for (const [key, v] of Object.entries(labels)) assert.ok(isPair(v), `labels.${key}`);
  for (const [, s, r] of card.rows) assert.ok(isPair(s) && isPair(r));
  for (const [name, scene] of Object.entries(scenes)) {
    scene.steps.forEach((st, i) => {
      assert.ok(st.story && st.real && st.slip, `${name} step ${i + 1}`);
      if (st.guess) assert.ok(isPair(st.guess), `${name} step ${i + 1} guess`);
    });
  }
  for (const row of catalogs.rows) for (const key of ["label", "polaris", "unity"]) assert.ok(isPair(row[key]), `${row.label[1]}.${key}`);
  for (const e of engines) assert.ok(isPair(e.sub) && isPair(e.ask), e.id);
  for (const st of [...readingSteps, ...vaultSteps, ...annexSteps]) {
    assert.ok(st.story && st.real && st.slip);
    if (st.guess) assert.ok(isPair(st.guess));
  }
  assert.equal(legend.length, 6);
});

test("every image the pages load is in assets/", () => {
  const files = ["index.html", ...readdirSync(new URL("src/", root)).map((f) => `src/${f}`)];
  const refs = new Set(files.flatMap((f) => [...readFileSync(new URL(f, root), "utf8").matchAll(/assets\/[\w.-]+/g)].map((m) => m[0])));
  assert.ok(refs.size >= 9);
  for (const ref of refs) assert.ok(existsSync(new URL(ref, root)), ref);
});

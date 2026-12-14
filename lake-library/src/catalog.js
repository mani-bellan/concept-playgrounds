// A tiny catalog: one pointer per table, swapped only if the writer's base is still current.
// The Front desk and the Stacks are drawn from what this model does, so the story can't drift
// from the rule it teaches.

export const META = { 41: "00041-77ab", 42: "00042-9f1c", 43: "00043-c2d7", 44: "00044-1e9a" };

export function createCatalog() {
  // Each edition (Iceberg metadata version) lists the data files that make up the table.
  return {
    tables: {
      "sales.orders": {
        version: 42,
        editions: {
          41: ["dec01/00000-a1.parquet", "dec01/00001-b2.parquet", "dec02/00000-c3.parquet", "dec03/00000-e5.parquet"],
          42: ["dec01/00000-a1.parquet", "dec01/00001-b2.parquet", "dec02/00002-d4.parquet", "dec03/00000-e5.parquet"],
        },
      },
    },
  };
}

export function metadataLocation(version) {
  return `s3://lake/sales/orders/metadata/${META[version]}.metadata.json`;
}

export function loadTable(catalog, name) {
  const t = catalog.tables[name];
  return { version: t.version, metadataLocation: metadataLocation(t.version), files: t.editions[t.version] };
}

// Commit a change built on edition `base`. Succeeds only if `base` is still current (compare-and-swap).
export function commit(catalog, name, { base, add = [] }) {
  const t = catalog.tables[name];
  if (t.version !== base) return { ok: false, status: 409, current: t.version };
  const version = t.version + 1;
  t.editions[version] = [...t.editions[base], ...add];
  t.version = version;
  return { ok: true, status: 200, version };
}

// The Front desk's second scene: Flink and Spark both start from edition 42.
export function twoWriters() {
  const cat = createCatalog();
  const base = loadTable(cat, "sales.orders").version;
  const flink = commit(cat, "sales.orders", { base, add: ["dec04/00000-f1.parquet"] });
  const spark = commit(cat, "sales.orders", { base, add: ["dec02/00003-s1.parquet"] });
  const retryBase = loadTable(cat, "sales.orders").version;
  const retry = commit(cat, "sales.orders", { base: retryBase, add: ["dec02/00003-s1.parquet"] });
  return { base, flink, spark, retryBase, retry, final: loadTable(cat, "sales.orders") };
}

// The Vault: grants decide who gets a pass, and a pass opens one table's folder until it expires.
export const GRANTS = { "etl-spark": ["sales.orders"], "bi-trino": ["sales.orders"], "bi-duckdb": ["sales.orders", "sales.customers"] };
export const PASS_SECONDS = 900;
export const folder = (table) => `s3://lake/${table.replace(".", "/")}/`;

export function requestPass(principal, table, now = 0) {
  if (!(GRANTS[principal] || []).includes(table)) return { ok: false, status: 403 };
  return { ok: true, prefix: folder(table), expires: now + PASS_SECONDS };
}

// What storage says when someone opens a file with a pass (or with old long-lived bucket keys).
export function openFile(key, path, now = 0) {
  if (key === "bucket-keys") return "ok"; // storage can't tell who you are to the catalog
  if (!key?.ok) return "no-pass";
  if (now >= key.expires) return "expired";
  return path.startsWith(key.prefix) ? "ok" : "denied";
}

// The Annex: branches are named pointers to snapshots inside one table.
export function createRefs(snapshot) {
  return { snapshots: { [snapshot]: { parent: null } }, refs: { main: snapshot } };
}

export function branch(t, name, from = "main") {
  t.refs[name] = t.refs[from];
}

export function commitTo(t, ref, { base, snapshot }) {
  if (t.refs[ref] !== base) return { ok: false, status: 409 };
  t.snapshots[snapshot] = { parent: base };
  t.refs[ref] = snapshot;
  return { ok: true, snapshot };
}

function isAncestor(t, older, newer) {
  for (let s = newer; s != null; s = t.snapshots[s].parent) if (s === older) return true;
  return false;
}

// Move `ref` forward to `to`'s snapshot, only if `ref` hasn't moved since `to` branched off it.
export function fastForward(t, ref, to) {
  if (!isAncestor(t, t.refs[ref], t.refs[to])) return { ok: false, status: 409 };
  t.refs[ref] = t.refs[to];
  return { ok: true, snapshot: t.refs[ref] };
}

// The Annex scene: fix refunds on a branch, check them, publish with a fast-forward, and tag it.
export function annex() {
  const t = createRefs(7741);
  const states = [];
  const snap = (label) => states.push({ label, refs: { ...t.refs }, snapshots: Object.keys(t.snapshots).map(Number) });
  snap("start");
  branch(t, "audit");
  snap("branch");
  const write = commitTo(t, "audit", { base: 7741, snapshot: 8120 });
  snap("write");
  snap("check");
  const publish = fastForward(t, "main", "audit");
  snap("publish");
  t.refs["eoy-2026"] = t.refs.main; // a tag: a pointer that never moves
  snap("tag");
  // Had someone committed to main meanwhile, the fast-forward would be refused.
  const u = createRefs(7741);
  branch(u, "audit");
  commitTo(u, "audit", { base: 7741, snapshot: 8120 });
  commitTo(u, "main", { base: 7741, snapshot: 7902 });
  return { states, write, publish, refused: fastForward(u, "main", "audit") };
}

// The Stacks: what a folder listing shows versus what the current edition lists.
export const ORPHAN = "dec03/00007-f9.parquet"; // a write that crashed before it committed
export function stacks() {
  const cat = createCatalog();
  const t = cat.tables["sales.orders"];
  const current = new Set(t.editions[t.version]);
  const ever = new Set(Object.values(t.editions).flat());
  const listing = [...ever, ORPHAN].sort();
  return listing.map((file) => ({
    file,
    kind: current.has(file) ? "current" : ever.has(file) ? "old" : "orphan",
  }));
}

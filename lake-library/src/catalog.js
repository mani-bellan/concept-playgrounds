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

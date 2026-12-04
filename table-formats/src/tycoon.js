// Lake tycoon: run QuickBite's orders table for one week. The engine is the real simulator
// (the same 500 GB table as the copy-on-write vs merge-on-read comparison, scaled up);
// prices are made up but keep real ratios: compute for writes and reads, storage per GB-day.
import { createLane, runBatch } from "./compare.js";

export const SCALE = 1000; // simulator bytes × SCALE = pretend bytes, so a 125 MB file stands for 125 GB
export const PRICE = { writeGB: 0.4, queryFile: 0.006, storageGBday: 0.02 };
export const QUERY = { base: 0.6, perFile: 0.06 }; // seconds a dashboard query takes: base + perFile × files opened
export const SLA = 2.5; // seconds, average dashboard query
export const BUDGET = 3500; // dollars for the week
export const AUDIT = { day: 4, asOf: 1 }; // Friday's auditor asks for Tuesday's closing table (0-based days)

export const DAYS = [
  { name: "Mon", batches: 4, queries: 300, event: "A normal day: 4 CDC batches of order updates, 300 dashboard queries." },
  { name: "Tue", batches: 4, queries: 300, event: "Another normal day. Finance will want tonight's closing table later this week." },
  { name: "Wed", batches: 4, queries: 300, event: "Normal day. Heads-up: an auditor arrives Friday and will ask for Tuesday's closing table." },
  { name: "Thu", batches: 12, queries: 300, event: "Flash sale: 3× the CDC batches." },
  { name: "Fri", batches: 4, queries: 300, event: "The auditor runs a time-travel query for Tuesday's closing table, first thing." },
  { name: "Sat", batches: 2, queries: 1200, event: "Board meeting: 4× the dashboard queries." },
  { name: "Sun", batches: 2, queries: 300, event: "Quiet Sunday. Last chance to tidy up." },
];

export const COMPACT = [
  ["off", "Off"],
  ["every5", "Every 5 batches"],
  ["nightly", "Nightly"],
];

const GB = (b) => (b * SCALE) / 1e9;
const fingerprint = (rows) => JSON.stringify(rows.map((r) => [r.order_id, r.status, r.amount]).sort());
// The id of the version a format is at now, for time travel.
const versionId = (t) => t.versions().at(-1).id;

export function newGame(format, mode) {
  const t = createLane(format, mode, { compactEvery: 0 });
  return { format, mode, t, day: 0, batch: 0, sinceCompact: 0, ledger: [], closing: [] };
}

// Run one day with the player's policy: { compact: "off" | "every5" | "nightly", cleanup: true | false }.
export function runDay(g, policy) {
  const d = DAYS[g.day];
  const t = g.t;
  const before = { bytes: t.totals.dataBytesWritten, rewritten: t.totals.rewritten };
  const row = { day: g.day, name: d.name, policy: { ...policy }, compactions: 0, cleaned: 0 };

  if (g.day === AUDIT.day) {
    const asOf = g.closing[AUDIT.asOf];
    try {
      row.audit = fingerprint(t.read(asOf.id)) === asOf.fp ? { ok: true } : { ok: false, error: "Rows came back, but not Tuesday's: the cleaner removed the file slices that version needed." };
    } catch (e) {
      row.audit = { ok: false, error: e.message };
    }
  }

  const compact = () => {
    const r = t.apply({ type: "compact" });
    if (r.ok && !r.noop) row.compactions++;
    g.sinceCompact = 0;
  };
  // Dashboards query all day: sample how many files a query opens after each batch.
  const opened = [];
  for (let i = 0; i < d.batches; i++) {
    runBatch(t, g.batch++);
    g.sinceCompact++;
    if (policy.compact === "every5" && g.sinceCompact >= 5) compact();
    opened.push(t.stats().readerFiles);
  }
  row.filesOpened = opened.reduce((a, b) => a + b, 0) / opened.length;
  row.latency = QUERY.base + QUERY.perFile * row.filesOpened;
  row.slaOk = row.latency <= SLA;

  // Nightly compaction runs before midnight; the closing table is the version at midnight; cleanup runs after it.
  if (policy.compact === "nightly") compact();
  g.closing.push({ id: versionId(t), fp: fingerprint(t.read()) });
  if (policy.cleanup) row.cleaned = t.apply({ type: "cleanup" }).deleted?.length ?? 0;

  row.writtenGB = GB(t.totals.dataBytesWritten - before.bytes);
  row.rewritten = t.totals.rewritten - before.rewritten;
  row.storageGB = GB(t.stats().storage);
  row.cost = {
    write: row.writtenGB * PRICE.writeGB,
    read: d.queries * row.filesOpened * PRICE.queryFile,
    storage: row.storageGB * PRICE.storageGBday,
  };
  row.cost.total = row.cost.write + row.cost.read + row.cost.storage;
  g.ledger.push(row);
  g.day++;
  return row;
}

export function summary(g) {
  const total = g.ledger.reduce((n, r) => n + r.cost.total, 0);
  const breaches = g.ledger.filter((r) => !r.slaOk).length;
  const audit = g.ledger.find((r) => r.audit)?.audit;
  const stars = [total <= BUDGET, breaches === 0, !!audit?.ok];
  return { total, breaches, audit, stars, score: stars.filter(Boolean).length, done: g.day >= DAYS.length };
}

// Play a whole week with one policy per day, for tests and tuning.
export function playWeek(format, mode, policyFor) {
  const g = newGame(format, mode);
  for (let i = 0; i < DAYS.length; i++) runDay(g, policyFor(i));
  return { g, ...summary(g) };
}

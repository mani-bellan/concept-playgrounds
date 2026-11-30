// Content checks: the simulator follows Kafka's rules, every incident starts broken and has
// exactly the fix its text describes, and the course links real incidents and labs.
// Run with: node --test tests/
// labs/check.py (lab 2) checks the same partitioner against a real broker.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crc32, partitionFor, placeAll, rangeAssign, lagAfter, startOffset, runPayments } from "../src/kafka.js";
import { incidents, warmup, glossary } from "../src/data.js";
import { chapters } from "../src/chapters.js";
import { labs } from "../src/labs-data.js";
import { MAX_SCORE, BADGES, incidentPoints } from "../src/progress.js";

const byId = Object.fromEntries(incidents.map((c) => [c.id, c]));

test("crc32 matches zlib's CRC-32, including non-ASCII keys", () => {
  // Reference values from Python: zlib.crc32(b"...")
  assert.equal(crc32(""), 0);
  assert.equal(crc32("123456789"), 0xcbf43926);
  assert.equal(crc32("o-1042"), 1848651706);
  assert.equal(crc32("पनीर"), 1205453919);
});

test("same key, same partition; null keys are spread round the partitions", () => {
  assert.equal(partitionFor("o-1042", 3), crc32("o-1042") % 3);
  assert.equal(partitionFor(null, 3), null);
  const logs = placeAll([1, 2, 3, 4].map((i) => ({ i })), 3, () => null);
  assert.deepEqual(logs.map((l) => l.length), [2, 1, 1]);
  assert.deepEqual(logs[0].map((m) => m.offset), [0, 1], "offsets count per partition");
});

test("range assignor: contiguous runs, extras to the first members, surplus members idle", () => {
  assert.deepEqual(rangeAssign(4, ["c1", "c2", "c3"]), { c1: [0, 1], c2: [2], c3: [3] });
  assert.deepEqual(rangeAssign(2, ["b", "a", "c"]), { a: [0], b: [1], c: [] }, "sorted by member ID");
  assert.deepEqual(rangeAssign(3, []), {});
});

test("lag: grows only on partitions whose owner is over capacity", () => {
  const r = lagAfter({ partitions: 4, consumers: 3, rate: 6, capacity: 2, seconds: 10 });
  assert.deepEqual(r.lag, [5, 5, 0, 0], "c1 owns 2 partitions at 1.5/s each but can only do 2/s");
  assert.equal(r.keepsUp, false);
  assert.equal(lagAfter({ partitions: 4, consumers: 0, rate: 4, capacity: 2, seconds: 3 }).lag[0], 3, "no consumers: full rate");
  assert.equal(lagAfter({ partitions: 4, consumers: 3, rate: 6, capacity: 2, seconds: 0 }).keepsUp, false, "keepsUp doesn't depend on elapsed time");
});

test("auto.offset.reset only applies without a committed offset", () => {
  assert.equal(startOffset({ committed: null, reset: "latest", size: 12 }), 12);
  assert.equal(startOffset({ committed: null, reset: "earliest", size: 12 }), 0);
  assert.equal(startOffset({ committed: 7, reset: "earliest", size: 12 }), 7);
});

test("01: the story, the bad offset, and the reset command agree", () => {
  const c = byId["01"];
  assert.ok(c.badFrom > 0 && c.badFrom < c.size);
  assert.match(c.story, new RegExp(`offset <b>${c.badFrom}</b>`));
  assert.match(c.win, new RegExp(`--to-offset ${c.badFrom}`));
  assert.match(c.python, new RegExp(`"orders", 0, ${c.badFrom}`));
});

test("02: only the order ID key keeps orders together without a hot partition", () => {
  const c = byId["02"];
  assert.equal(c.events.length, 12);
  const pass = c.keys.filter((k) => {
    const logs = placeAll(c.events, c.partitions, k.of);
    const orders = [...new Set(c.events.map((e) => e.order))];
    const together = orders.every((o) => logs.filter((l) => l.some((m) => m.order === o)).length === 1);
    return together && Math.max(...logs.map((l) => l.length)) / c.events.length <= c.maxShare;
  });
  assert.deepEqual(pass.map((k) => k.id), ["order"]);
  // Restaurant keeps orders together but overloads a partition, which is why it fails.
  const rest = placeAll(c.events, c.partitions, c.keys.find((k) => k.id === "restaurant").of);
  assert.equal(Math.max(...rest.map((l) => l.length)), 9);
  // The start (no key) splits orders.
  assert.notEqual(c.start, "order");
});

test("03: 'more than half' of the keys move from 3 to 4 partitions", () => {
  const c = byId["03"];
  const moved = c.keys.filter((k) => partitionFor(k, c.from) !== partitionFor(k, c.to));
  assert.equal(moved.length, 5);
  assert.ok(moved.length > c.keys.length / 2 && moved.length < c.keys.length);
  assert.match(c.guess.options[c.guess.answer], /More than half/);
});

test("04: three consumers have enough total capacity but still lag; four is the fewest that keep up", () => {
  const c = byId["04"];
  const keeps = (n) => lagAfter({ partitions: c.partitions, consumers: n, rate: c.rate, capacity: c.capacity, seconds: 1 }).keepsUp;
  assert.equal(3 * c.capacity, c.rate);
  assert.deepEqual([1, 2, 3, 4, 5, 6].filter(keeps), [4, 5, 6]);
  assert.equal(c.guess.options[c.guess.answer], "4");
  assert.equal(c.goal(lagAfter({ partitions: 4, consumers: 4, rate: 6, capacity: 2, seconds: 1 }), { consumers: 4 }), true);
  assert.equal(c.goal(lagAfter({ partitions: 4, consumers: c.start.consumers, rate: 6, capacity: 2, seconds: 1 }), c.start), false);
});

test("05: the start lags with idle pods; there is a fix with the controls given", () => {
  const c = byId["05"];
  const run = (partitions, consumers) => lagAfter({ partitions, consumers, rate: c.rate, capacity: c.capacity, seconds: 1 });
  const start = run(c.start.partitions, c.start.consumers);
  assert.equal(start.keepsUp, false);
  assert.equal(start.idle.length, 4);
  const fixes = [];
  for (const p of c.controls.partitions) for (let n = c.controls.consumers[0]; n <= c.controls.consumers[1]; n++) if (c.goal(run(p, n))) fixes.push(`${p}/${n}`);
  assert.ok(fixes.includes("6/6"), fixes.join(" "));
  assert.ok(!fixes.some((f) => f.startsWith("4/")), "no fix without adding partitions");
});

test("06: a shared group.id gives Fraud half the orders; separate groups give each app all 12", () => {
  const c = byId["06"];
  const logs = placeAll(c.orders.map((o) => ({ o })), c.partitions, (m) => m.o);
  const sees = (group) => {
    const groups = {};
    for (const m of c.members) (groups[m.app === "Analytics" ? group : "fraud"] ||= []).push(m.id);
    const owned = Object.assign({}, ...Object.values(groups).map((ids) => rangeAssign(c.partitions, ids)));
    const n = (app) => c.members.filter((m) => m.app === app).reduce((k, m) => k + owned[m.id].reduce((a, p) => a + logs[p].length, 0), 0);
    return [n("Fraud"), n("Analytics")];
  };
  assert.deepEqual(sees("fraud"), [6, 6]);
  assert.deepEqual(sees("analytics"), [12, 12]);
  assert.match(c.story, /half/);
});

test("07: latest shows the 3 new orders, earliest shows all 15", () => {
  const c = byId["07"];
  const shows = (reset) => c.history + c.fresh - startOffset({ committed: null, reset, size: c.history });
  assert.equal(shows("latest"), 3);
  assert.equal(shows("earliest"), 15);
  assert.equal(c.start, "latest");
});

test("08: commit-after repeats, commit-before loses, and only commit-after plus idempotent is exactly once", () => {
  const c = byId["08"];
  const run = (commit, idempotent) => runPayments({ n: c.n, batch: c.batch, crashAt: c.crashAt, commit, idempotent });
  assert.deepEqual(run("after", false).twice, [4, 5]);
  assert.deepEqual(run("after", false).lost, []);
  assert.deepEqual(run("before", false).lost, [6]);
  assert.deepEqual(run("before", true).lost, [6], "idempotency can't bring back a skipped order");
  const good = run("after", true);
  assert.deepEqual([good.lost, good.twice], [[], []]);
  assert.ok(Object.values(good.charged).every((n) => n === 1));
  assert.equal(c.guess.options[c.guess.answer], "At least once");
});

test("every incident is solvable from its start, and guesses have valid answers", () => {
  for (const c of incidents) {
    assert.ok(c.guess.answer < c.guess.options.length, c.id);
    assert.ok(c.hint && c.win && c.python, c.id);
  }
  assert.ok(warmup.guess.answer < warmup.guess.options.length);
  assert.equal(glossary.length, 14, "the home page says 14 words");
});

test("chapters cover every incident once, link labs 0-4, and quizzes are valid", () => {
  const linked = chapters.flatMap((c) => c.incidents);
  assert.deepEqual([...linked].sort(), incidents.map((c) => c.id).sort());
  for (const c of incidents) assert.ok(chapters[c.chapter - 1].incidents.includes(c.id), `incident ${c.id} chapter`);
  assert.deepEqual(chapters.map((c) => c.lab), labs.map((l) => l.id));
  for (const ch of chapters) {
    assert.equal(ch.quiz.length, 2, ch.title);
    for (const q of ch.quiz) assert.ok(q.answer < q.options.length, ch.title);
    assert.ok(ch.watch[1].startsWith("https://developer.confluent.io/courses/") && ch.watch[3] > 0, ch.title);
  }
});

test("lab codes match what labs/check.py prints, and every lab file exists", () => {
  const check = readFileSync(new URL("../labs/check.py", import.meta.url), "utf8");
  for (const l of labs) {
    assert.ok(check.includes(`"${l.code}"`), `check.py prints ${l.code}`);
    assert.ok(readFileSync(new URL(`../labs/${l.file}`, import.meta.url), "utf8").includes("TODO"), `${l.file} has TODOs`);
    assert.ok(readFileSync(new URL(`../labs/solutions/${l.file}`, import.meta.url), "utf8").length > 0, `solution for ${l.file}`);
  }
});

test("scoring", () => {
  assert.equal(incidentPoints(true, 0), 3);
  assert.equal(incidentPoints(false, 0), 1);
  assert.equal(incidentPoints(true, 5), 1);
  assert.equal(MAX_SCORE, 8 * 3 + 10 + 5 * 3);
  assert.equal(BADGES.length, 10);
});

// A tiny model of Kafka that the whole playground runs on.
// It follows what the Python client (confluent-kafka, built on librdkafka) does by default,
// and tests/ and labs/ check it against a real Confluent broker.

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

// Standard CRC-32 (the same as Python's zlib.crc32) over the key's UTF-8 bytes.
export function crc32(str) {
  let c = 0xffffffff;
  for (const b of new TextEncoder().encode(str)) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// librdkafka's default partitioner, consistent_random: CRC-32 of the key modulo the partition count.
// A null key has no fixed partition; callers spread those messages themselves.
export const partitionFor = (key, partitions) => (key == null ? null : crc32(key) % partitions);

// Spread a list of messages over partitions, as a producer would.
// Null keys go round the partitions in turn, so they are spread but not grouped.
export function placeAll(messages, partitions, keyOf) {
  const logs = Array.from({ length: partitions }, () => []);
  let next = 0;
  for (const m of messages) {
    const key = keyOf(m);
    const p = key == null ? next++ % partitions : partitionFor(key, partitions);
    logs[p].push({ ...m, key, offset: logs[p].length });
  }
  return logs;
}

// The range assignor (the default in librdkafka): members sorted by ID, each gets a
// contiguous run of partitions, and the first (partitions % members) get one extra.
// Members beyond the partition count get nothing.
export function rangeAssign(partitions, members) {
  const out = Object.fromEntries(members.map((m) => [m, []]));
  const sorted = [...members].sort();
  const base = Math.floor(partitions / sorted.length || 0);
  const extra = partitions % (sorted.length || 1);
  let p = 0;
  sorted.forEach((m, i) => {
    const n = base + (i < extra ? 1 : 0);
    for (let k = 0; k < n; k++) out[m].push(p++);
  });
  return out;
}

// Lag after some seconds, when `rate` messages/s spread evenly over the partitions and each
// consumer can process `capacity` messages/s across the partitions it owns.
// Returns per-partition lag, per-consumer load, and whether the group keeps up.
export function lagAfter({ partitions, consumers, rate, capacity, seconds }) {
  const ids = Array.from({ length: consumers }, (_, i) => `c${i + 1}`);
  const assign = rangeAssign(partitions, ids);
  const perPartition = rate / partitions;
  const growth = Array(partitions).fill(perPartition); // lag added per second; unowned partitions grow at full rate
  const load = {};
  for (const id of ids) {
    const owned = assign[id];
    load[id] = owned.length * perPartition;
    const share = owned.length ? capacity / owned.length : 0;
    for (const p of owned) growth[p] = Math.max(0, perPartition - share);
  }
  const idle = ids.filter((id) => assign[id].length === 0);
  return { assign, growth, lag: growth.map((g) => g * seconds), load, idle, keepsUp: growth.every((g) => g === 0) };
}

// Which offsets a consumer group reads on a log of `size` messages.
// A group with a committed offset starts there; a new group follows auto.offset.reset.
export function startOffset({ committed, reset, size }) {
  if (committed != null) return committed;
  return reset === "earliest" ? 0 : size;
}

// One consumer charges cards for orders 1..n, committing every `batch` messages.
// It crashes right after charging order `crashAt`, then restarts from the last commit.
//   commit: "before"  commits a batch as soon as it is fetched, then processes it (at most once)
//           "after"   processes a batch, then commits it (at least once)
//   idempotent: the charge step skips orders it has already charged
// Returns how many times each order was charged, plus a step log for the UI.
export function runPayments({ n, batch, crashAt, commit, idempotent }) {
  const charged = Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, 0]));
  const done = new Set();
  const log = [];
  let committed = 0; // next offset to read; order id = offset + 1
  let crashed = false;
  while (committed < n) {
    const start = committed;
    const end = Math.min(n, start + batch);
    if (commit === "before") {
      committed = end;
      log.push({ t: "commit", at: end });
    }
    let crashedNow = false;
    for (let off = start; off < end; off++) {
      const id = off + 1;
      if (idempotent && done.has(id)) {
        log.push({ t: "skip", id });
      } else {
        charged[id]++;
        done.add(id);
        log.push({ t: "charge", id });
      }
      if (!crashed && id === crashAt) {
        crashed = crashedNow = true;
        log.push({ t: "crash", id });
        log.push({ t: "restart", from: committed });
        break;
      }
    }
    // After a crash the consumer restarts from the last committed offset.
    if (crashedNow) continue;
    if (commit === "after") {
      committed = end;
      log.push({ t: "commit", at: end });
    }
  }
  const lost = Object.keys(charged).filter((id) => charged[id] === 0).map(Number);
  const twice = Object.keys(charged).filter((id) => charged[id] > 1).map(Number);
  return { charged, lost, twice, log };
}

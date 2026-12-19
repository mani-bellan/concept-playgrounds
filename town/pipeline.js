// Each batch carries the full current state for a contiguous range of IDs.
// A replay can therefore use the same version check as a late delivery.
export function pipeline() {
  const stages = ["Checkout", "Kafka", "Spark", "Dashboard"];
  const queues = stages.map(() => []);
  const tables = stages.map(() => new Map());
  let version = 0;
  let last;
  function apply(stage, batch) {
    const table = tables[stage];
    for (let i = 0; i < batch.count; i++) {
      const key = 1042 + i;
      if (!table.has(key) || table.get(key).version < batch.version)
        table.set(key, batch);
    }
    queues[stage + 1]?.push(batch);
  }
  return {
    submit(order, count) {
      last = { ...order, count, version: ++version };
      apply(0, last);
    },
    replay() {
      queues[1].push(last);
    },
    tick(failed) {
      for (let i = stages.length - 1; i > 0; i--) {
        if (stages[i] !== failed && queues[i].length)
          apply(i, queues[i].shift());
      }
    },
    snapshot() {
      return stages.map((name, i) => ({
        name,
        pending: queues[i].length,
        count: tables[i].size,
        first: tables[i].get(1042),
        revenue: [...tables[i].values()].reduce(
          (sum, row) => sum + (row.status === "Delivered" ? row.amount : 0),
          0,
        ),
      }));
    },
  };
}

import { stops, order } from "./stops.js";

const net = (row) => (row?.status === "Delivered" ? row.amount : 0);

// Each message carries the checkout totals as of that update. All stages
// consume the same FIFO log, one entry per tick, even during recovery.
export function pipeline() {
  const stages = stops.map((stop) => ({
    ...stop,
    queue: [],
    count: 0,
    revenue: 0,
  }));
  const checkout = stages[0];
  let bulk,
    last,
    close,
    ticks = 0,
    cost = 0,
    streetOrders = 0;
  function send(batch) {
    const event = {
      batch,
      first: checkout.first,
      revenue: checkout.revenue,
      count: checkout.count,
    };
    checkout.batch = batch;
    stages[1].queue.push(event);
  }
  return {
    submit(input, count = 1) {
      last = { ...input, count, version: (last?.version ?? 0) + 1 };
      // The sandbox updates either QB-1042 alone, or that order and the
      // same 9,999 copies. Keep the identical copies as one range.
      checkout.revenue += net(last) - net(checkout.first);
      checkout.first = last;
      if (count > 1) {
        checkout.revenue +=
          (count - 1) * net(last) - (bulk ? (bulk.count - 1) * net(bulk) : 0);
        bulk = last;
      }
      checkout.count = (bulk?.count ?? 1) + streetOrders;
      send(last);
    },
    replay() {
      send({ ...last, replay: true });
    },
    tick(failed, traffic = false) {
      ticks++;
      for (let i = stages.length - 1; i > 0; i--) {
        const stage = stages[i];
        if (stage.id === failed || !stage.queue.length) continue;
        const event = stage.queue.shift();
        Object.assign(stage, event);
        stages[i + 1]?.queue.push(event);
        cost += event.batch.count > 1 ? 10 : 1;
      }
      if (!this.minutes) {
        const finance = stages.find((s) => s.id === "metrics");
        close = {
          revenue: finance.revenue,
          gap: checkout.revenue - finance.revenue,
        };
      }
      const hour = Math.floor(this.minutes / 60);
      const rush = hour === 12 || hour === 13 || hour === 19 || hour === 20;
      if (traffic && ticks % (rush ? 2 : 4) === 0) {
        const n = streetOrders++;
        const batch = {
          ...order,
          id: `QB-${11042 + n}`,
          version: 1,
          count: 1,
          customer: ["Anu", "Ravi", "Mei"][n % 3],
          city: ["Mumbai", "Chennai", "Bengaluru"][n % 3],
          amount: [250, 500, 750][n % 3],
        };
        checkout.count++;
        checkout.revenue += batch.amount;
        send(batch);
      }
    },
    get minutes() {
      return (9 * 60 + ticks * 15) % 1440;
    },
    get cost() {
      return cost;
    },
    get close() {
      return close;
    },
    get order() {
      return last;
    },
    snapshot() {
      return stages.map(({ queue, ...stage }) => ({
        ...stage,
        pending: queue.length,
        incoming: queue[0]?.batch,
      }));
    },
  };
}

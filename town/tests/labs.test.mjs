import test from "node:test";
import assert from "node:assert/strict";
import { labs } from "../labs.js";

const order = Object.freeze({ id: "QB-1042", city: "Pune", amount: 725, status: "Refunded", restaurant: "Pizza Palace" });

test("each lab starts unsolved and offers feedback and code for every setting", () => {
  for (const [id, { controls, run }] of Object.entries(labs)) {
    const [first, second] = controls;
    const solutions = [];
    for (let i = 0; i < first.length - 1; i++) {
      for (let j = 0; j < second.length - 1; j++) {
        const result = run(order, i, j);
        assert.ok(result.feedback && result.code && result.rows.length, id);
        if (result.ok) solutions.push([i, j]);
      }
    }
    assert.equal(run(order, 0, 0).ok, false, id);
    assert.ok(solutions.length, id);
  }
});

test("atomic writes roll back together and commit together", () => {
  const stored = (atomic, healthy) => labs.db.run(order, atomic, healthy).rows.map(row => row[2]);
  assert.deepEqual(stored(0, 0), ["QB-1042 · ₹725", "Empty"]);
  assert.deepEqual(stored(1, 0), ["Empty", "Empty"]);
  assert.deepEqual(stored(1, 1), ["QB-1042 · ₹725", "QB-1042"]);
});

test("only a position-aware update keeps the current row through replay", () => {
  for (const status of ["Delivered", "Refunded", "Cancelled"]) {
    const replay = mode => labs.cdc.run({ ...order, status }, mode, 0).rows.at(-1)[2];
    assert.equal(replay(0), `Placed, ${status}, Placed`);
    assert.equal(replay(1), "Placed");
    assert.equal(replay(2), status);
  }
});

test("shuffle conserves rows, but adding workers alone cannot split the hot city", () => {
  for (const extra of [0, 1, 2]) {
    const city = labs.spark.run(order, 0, extra);
    assert.ok(city.rows[0][1] >= 9);
    assert.equal(city.rows.reduce((n, row) => n + row[1], 0), 12);
    const balanced = labs.spark.run(order, 1, extra);
    assert.ok(balanced.rows.every(row => row[1] === 12 / (extra + 2)));
    assert.equal(balanced.ok, extra > 0);
  }
});

test("order grain avoids counting the original amount twice", () => {
  assert.equal(labs.model.run(order, 0, 1).rows[0][2], "₹1,450");
  assert.deepEqual(labs.model.run(order, 1, 1).rows[0], ["Pune", "Refunded", "₹725"]);
});

test("a retry without a dependency still publishes stale data", () => {
  const report = (wait, retry) => labs.scheduler.run(order, wait, retry).rows.find(row => row[1] === "Report")[2];
  assert.match(report(0, 1), /yesterday/);
  assert.equal(report(1, 0), "Blocked");
  assert.equal(report(1, 1), "Published QB-1042");
});

test("freshness and uniqueness detect different incidents", () => {
  const alerts = (limit, unique) => labs.quality.run(order, limit, unique).rows.map(row => row[2]);
  assert.deepEqual(alerts(1, 0), ["Quiet", "Alert", "Quiet"]);
  assert.deepEqual(alerts(0, 1), ["Quiet", "Quiet", "Alert"]);
  assert.deepEqual(alerts(1, 1), ["Quiet", "Alert", "Alert"]);
  assert.equal(labs.quality.run(order, 2, 1).ok, false);
});

test("the writer needs both relevant retrieval and supplied evidence", () => {
  const cost = labs.ai.run(order, 1, 1);
  assert.deepEqual(cost.rows.map(row => row[2]), ["1.00", "0.50", "0.50"]);
  assert.match(cost.feedback, /\[B\].*₹725/);
  assert.equal(labs.ai.run(order, 1, 0).ok, false);
  assert.equal(labs.ai.run(order, 2, 1).ok, false);
});

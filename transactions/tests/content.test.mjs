import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { create } from "../content.js";

const order = Object.freeze({ id: "QB-1042", customer: "Priya", city: "Chennai", amount: 500, status: "Delivered", version: 1 });

test("a waiting replacement loses the fee even with two confirmed commits", () => {
  const { rows, ok } = create(order).simulator.run([0, 0, 0, 0, 0]);
  assert.equal(ok, false);
  assert.deepEqual(rows, [
    ["A", "Read", "₹500 · v1"], ["B", "Read", "₹500 · v1"],
    ["A", "Update", "₹500 · v1"], ["B", "Wait", "₹500 · v1"],
    ["A", "Commit", "₹540 · v2"], ["B", "Commit", "₹480 · v3"],
  ]);
});

test("all schedules preserve only committed edits and require overlap to win", () => {
  const { simulator } = create({ ...order, amount: 750 });
  const schedules = simulator.controls.reduce((prefixes, [, ...choices]) =>
    prefixes.flatMap(prefix => choices.map((_, index) => [...prefix, index])), [[]]);
  for (const indices of schedules) {
    const [serial, reverse, method, retry, rollback] = indices;
    const { rows, steps, ok } = simulator.run(indices);
    const conflict = !serial && !rollback && method === 2;
    const stopped = conflict && !retry;
    const overwritten = !serial && method === 0;
    const firstOnly = reverse ? 730 : 790;
    const secondOnly = reverse ? 790 : 730;
    const final = stopped ? firstOnly : rollback || overwritten ? secondOnly : 770;
    assert.equal(rows.at(-1)[2], `₹${final} · v${rollback || stopped ? 2 : 3}`, indices.join());
    assert.equal(rows.some(([, action]) => action === "No match"), conflict);
    assert.equal(rows.filter(([, action]) => action === "Read").length, conflict && retry ? 3 : 2);
    assert.equal(steps.length, rows.length);
    assert.equal(ok, !serial && final === 770);
  }
});

test("standalone SQLite exercises print the advertised results for each receipt status", () => {
  for (const [amount, status] of [[250, "Cancelled"], [500, "Delivered"], [750, "Refunded"]]) {
    const { labs } = create({ ...order, amount, status });
    for (const lab of labs) {
      const output = execFileSync("python3", ["-c", lab.code], { encoding: "utf8" });
      assert.equal(output.trim(), lab.expected, lab.title);
    }
  }
});

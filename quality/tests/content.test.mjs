import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { create } from "../content.js";

const order = Object.freeze({ id: "QB-1042", customer: "Priya", city: "Chennai", amount: 500, status: "Delivered" });

test("only row quarantine with the correct rules and alert threshold solves the case", () => {
  const { controls, run } = create(order).simulator;
  const settings = controls.reduce((all, [, ...options]) =>
    all.flatMap(indices => options.map((_, i) => [...indices, i])), [[]]);
  assert.deepEqual(settings.filter(indices => run(indices).ok), [[1, 1, 1, 1]]);
  assert.deepEqual(run([1, 1, 1, 1]).rows, [
    ["18:00", "None", 0, 2, "₹620", "₹620", "Quiet"],
    ["18:10", "replay", 1, 2, "₹620", "₹620", "Quiet"],
    ["18:20", "replay + missing amount", 2, 2, "₹620", "₹620", "Page"],
  ]);
});

test("alerting alone leaves bad rows in reports; holding snapshots also blocks good orders", () => {
  const { run } = create(order).simulator;
  assert.deepEqual(run([0, 0, 0, 0]).rows[2], ["18:20", "None", 0, 4, "₹1120", "₹1120", "Quiet"]);
  assert.deepEqual(run([1, 1, 0, 1]).rows[2], ["18:20", "replay + missing amount", 0, 4, "₹1120", "₹1120", "Page"]);
  assert.deepEqual(run([1, 1, 2, 1]).rows[2], ["18:20", "replay + missing amount", 4, 0, "₹0", "₹0", "Page"]);
  assert.deepEqual(run([2, 1, 1, 0]).rows[0], ["18:00", "note", 1, 1, "₹500", "₹500", "Page"]);
});

test("a duplicate can inflate order value without affecting net sales", () => {
  for (const status of ["Cancelled", "Refunded"]) {
    const { run } = create({ ...order, status, amount: 750 }).simulator;
    assert.deepEqual(run([0, 0, 0, 0]).rows[1].slice(3, 6), [3, "₹1620", "₹120"]);
    assert.deepEqual(run([1, 1, 1, 1]).rows[1].slice(3, 6), [2, "₹870", "₹120"]);
  }
});

test("each standalone Python lab prints the advertised output", () => {
  const { labs } = create({ ...order, amount: 250 });
  assert.equal(labs.length, 3);
  for (const { title, code, expected } of labs) {
    assert.equal(execFileSync("python3", ["-c", code], { encoding: "utf8" }).trimEnd(), expected, title);
  }
});

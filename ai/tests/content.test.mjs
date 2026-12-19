import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { create } from "../content.js";

const order = Object.freeze({
  id: "QB-1042", customer: "Priya", city: "Chennai", amount: 500, status: "Delivered",
  item: "Margherita", restaurant: "Pizza Palace", count: 1, version: 1,
});
const { simulator, labs } = create(order);

test("a perfect match from another receipt cannot substantiate an answer", () => {
  const result = simulator.run(simulator.controls.map(() => 0));
  assert.equal(result.ok, false);
  assert.equal(result.bars[0], 1);
  assert.match(result.rows[0][0], /^QB-1008:/);
  assert.match(result.feedback, /Original price: unknown · Status: unknown · Tip: ₹50 \(invented\)/);
});

test("a compound query needs two field hits or one paired hit", () => {
  const lines = simulator.run([1, 1, 0, 1, 1, 1]);
  assert.deepEqual(lines.bars, [1 / Math.sqrt(2), 1 / Math.sqrt(2), 0, 0]);
  assert.ok(lines.ok);
  assert.match(lines.feedback, /₹500 \[QB-1042:1\] · Status: Delivered \[QB-1042:2\]/);
  assert.match(simulator.run([1, 1, 0, 1, 0, 1]).feedback, /Status: unknown/);
  assert.match(simulator.run([1, 1, 0, 0, 1, 1]).feedback, /Nothing cleared/);
  const paired = simulator.run([1, 1, 1, 0, 0, 1]);
  assert.ok(paired.ok);
  assert.match(paired.feedback, /₹500 \[QB-1042:1\] · Status: Delivered \[QB-1042:1\]/);
});

test("all control combinations award success only for supported claims on the shared order", () => {
  const { controls, run } = create({ ...order, amount: 750, status: "Refunded", city: "Delhi", count: 20 }).simulator;
  const combinations = controls.reduce((all, [, ...options]) =>
    all.flatMap(indices => options.map((_, i) => [...indices, i])), [[]]);
  for (const indices of combinations) {
    const result = run(indices);
    const sent = result.rows.filter(row => row[3] === "Sent");
    assert.ok(result.rows.some(row => row[1].includes("Delhi")));
    assert.ok(result.bars.every((score, i) => score >= 0 && score <= (i ? result.bars[i - 1] : 1)));
    assert.ok(sent.length <= [1, 2, 0][indices[4]]);
    const relevant = sent.filter(row => row[0].startsWith("QB-1042:"));
    const price = relevant.find(row => row[1].includes("₹750"));
    const status = relevant.find(row => row[1].includes("Refunded"));
    assert.ok(result.feedback.includes(price ? `₹750 [${price[0]}]` : "Original price: unknown"));
    assert.ok(result.feedback.includes(status ? `Refunded [${status[0]}]` : "Status: unknown"));
    assert.equal(result.ok, Boolean(price && status && sent.length === relevant.length && indices[5]), indices.join());
  }
});

test("standalone Python labs print the promised output, including after the suggested edits", () => {
  const python = code => execFileSync("python3", ["-I", "-c", code], { encoding: "utf8" }).trimEnd();
  for (const lab of labs) assert.equal(python(lab.code), lab.expected);
  assert.match(python(labs[0].code.replace('"cost", "price"', '"cost", "price", "bill"')), /bill and city \[1, 0, 1, 0\]$/);
  assert.equal(python(labs[1].code.replace("0.6", "0.8")), "");
  assert.equal(python(labs[2].code.replace('["A", "B"]', '["A"]')), "price: ₹500 [A]\nstatus: unknown\ntip: unknown");
});

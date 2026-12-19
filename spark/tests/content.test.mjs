import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { create } from "../content.js";

const order = { id: "QB-1042", city: "Chennai", amount: 500, count: 1, status: "Delivered" };

test("default rush leaves a straggler; splitting it balances four workers", () => {
  const { run } = create(order).simulator;
  const initial = run([0, 0, 0, 0]);
  assert.equal(initial.ok, false);
  assert.deepEqual(initial.rows, [[1, "P0:20", "20 s"], [2, "P1:4", "4 s"]]);
  assert.equal(initial.stats[1][1], "1.67×");
  const balanced = run([1, 2, 1, 2]);
  assert.equal(balanced.stats[1][1], "1.00×");
  assert.deepEqual(balanced.bars, [1, 1, 1, 1]);
});

for (const status of ["Delivered", "Cancelled", "Refunded"]) {
  const { simulator, labs, chapters } = create(Object.freeze({ ...order, count: 10000, status }));
  test(`${status}: every schedule preserves rows and sales`, () => {
    const choices = simulator.controls.reduce((sets, [, ...values]) =>
      sets.flatMap(set => values.map((_, i) => [...set, i])), [[]]);
    const solutions = [];
    for (const indices of choices) {
      const result = simulator.run(indices);
      const times = result.rows.map(row => parseInt(row[2]));
      const total = indices[0] ? (status === "Delivered" ? 16 : 15) : 24;
      assert.equal(times.reduce((a, b) => a + b), total);
      assert.equal(result.stats[0][1], `${total} rows`);
      assert.equal(result.stats[2][1], `${Math.max(...times)} s`);
      assert.equal(result.stats[3][1], status === "Delivered" ? "₹5001500" : "₹1500");
      if (result.ok) solutions.push(indices);
    }
    assert.deepEqual(solutions, [[1, 2, 1, 2], [1, 2, 2, 2]]);
  });

  test(`${status}: Python labs match their output and PySpark snippets parse`, () => {
    for (const lab of labs) {
      const output = execFileSync("python3", ["-c", lab.code], { encoding: "utf8" });
      assert.equal(output.trim(), lab.expected);
    }
    const examples = chapters.map(c => c.code).concat(
      simulator.run([0, 0, 0, 0]).code, simulator.run([1, 2, 1, 2]).code);
    execFileSync("python3", ["-c", "import ast, sys; ast.parse(sys.stdin.read())"], { input: examples.join("\n") });
  });
}

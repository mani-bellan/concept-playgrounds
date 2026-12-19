import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { create } from "../content.js";

const receipts = ["Delivered", "Cancelled", "Refunded"].map((status, i) => Object.freeze({
  id: "QB-1042", customer: "Priya", status, amount: 250 * (i + 1), city: ["Chennai", "Mumbai", "Bengaluru"][i],
}));
const python = code => execFileSync("python3", ["-c", code], { encoding: "utf8" }).trim();

test("a gap and two kinds of stale writes fail for distinct reasons", () => {
  const { run } = create(receipts[0]).simulator;
  const stats = indices => Object.fromEntries(run(indices).stats);
  assert.equal(stats([0, 0, 0, 0])["Live tickets"], 2);
  assert.equal(stats([1, 0, 0, 2]).Test, "Open");
  assert.equal(stats([1, 1, 0, 0]).Test, "Absent");
  assert.equal(stats([1, 1, 1, 0])["QB-1042"], "Placed");
  assert.deepEqual(stats([1, 1, 1, 1]), { "Live tickets": 4, "QB-1042": "Delivered", Test: "Open", Ignored: 2 });
  assert.deepEqual(stats([1, 1, 1, 2]), { "Live tickets": 3, "QB-1042": "Delivered", Test: "Absent", Ignored: 3 });
});

for (const receipt of receipts) {
  const { simulator, labs } = create(receipt);
  test(`${receipt.status}: only a complete, retry-safe display wins`, () => {
    const choices = simulator.controls.reduce((sets, [, ...options]) =>
      sets.flatMap(set => options.map((_, i) => [...set, i])), [[]]);
    const solutions = choices.filter(indices => simulator.run(indices).ok);
    assert.deepEqual(solutions, [[1, 1, 1, 2]]);
    const result = simulator.run(solutions[0]);
    assert.equal(result.rows.length, 9);
    assert.equal(Object.fromEntries(result.stats)[receipt.id], receipt.status);
    assert.equal(python(result.code), `{'Quiet': 'Paid', '${receipt.id}': '${receipt.status}', 'New': 'Placed'}`);
  });

  test(`${receipt.status}: Python labs run independently and match their answers`, () => {
    assert.equal(labs.length, 3);
    for (const lab of labs) assert.equal(python(lab.code), lab.expected, lab.title);
  });
}

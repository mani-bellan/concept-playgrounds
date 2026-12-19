import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { create } from "../content.js";

const order = Object.freeze({
  id: "QB-1042", customer: "Priya", city: "Chennai", amount: 500,
  status: "Delivered", item: "Margherita", restaurant: "Pizza Palace", count: 1, version: 1,
});

test("every control combination agrees with its displayed SQL; only one solves the mission", () => {
  const sim = create(order).simulator;
  const cases = sim.controls.reduce((prefixes, [, ...choices]) =>
    prefixes.flatMap(prefix => choices.map((_, i) => [...prefix, i])), [[]]);
  const results = cases.map(indices => sim.run(indices));
  assert.deepEqual(cases.filter((_, i) => results[i].ok), [[1, 1, 3]]);
  const actual = execFileSync("python3", ["-c", `
import json, sqlite3, sys
db = sqlite3.connect(':memory:')
db.executescript('''
CREATE TABLE fact_orders(customer_id, order_day, amount);
INSERT INTO fact_orders VALUES (42,4,500), (42,5,300);
CREATE VIEW fact_updates AS SELECT * FROM fact_orders UNION ALL SELECT * FROM fact_orders;
CREATE TABLE customer_versions(customer_id, city, start_day, end_day);
INSERT INTO customer_versions VALUES (42,'Chennai',1,5), (42,'Mumbai',5,NULL);
CREATE TABLE customer_overwrite(customer_id, city, start_day, end_day);
INSERT INTO customer_overwrite VALUES (42,'Mumbai',1,NULL);
''')
print(json.dumps([db.execute(sql).fetchall() for sql in json.load(sys.stdin)]))
`], { input: JSON.stringify(results.map(r => r.code)) });
  assert.deepEqual(results.map(r => r.rows), JSON.parse(actual));
});

test("a balanced grand total can still misplace an entire batch", () => {
  const sim = create({ ...order, count: 10000, amount: 750, status: "Refunded", city: "Mumbai" }).simulator;
  const current = sim.run([1, 1, 1]);
  assert.equal(current.ok, false);
  assert.deepEqual(current.rows, [["Pune", 10001, 7500300]]);
  const historical = sim.run([1, 1, 3]);
  assert.equal(historical.ok, true);
  assert.deepEqual(historical.rows, [["Mumbai", 10000, 7500000], ["Pune", 1, 300]]);
});

test("each SQLite lab runs independently and prints its advertised result", () => {
  for (const receipt of [order, { ...order, city: "Mumbai", amount: 250, status: "Cancelled" }]) {
    for (const lab of create(receipt).labs) {
      const output = execFileSync("python3", ["-c", lab.code], { encoding: "utf8" });
      assert.equal(output.trimEnd(), lab.expected, lab.title);
    }
  }
});

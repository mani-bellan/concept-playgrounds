import test from "node:test";
import assert from "node:assert/strict";
import { pipeline } from "../pipeline.js";
import { connectedLabs, order, stops } from "../stops.js";
import { labs } from "../labs.js";

test("each building has a playable mission and its own full playground", () => {
  assert.equal(stops.length, 12);
  assert.equal(new Set(stops.map((s) => s.url.split("/")[0])).size, 12);
  for (const stop of stops) {
    const mission = connectedLabs[stop.id] ?? labs[stop.id];
    assert.ok(mission, stop.id);
    if (!connectedLabs[stop.id]) continue;
    for (const [a, b] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      assert.equal(
        Boolean(mission.run(order, a, b).ok),
        Boolean(a && b),
        stop.id,
      );
    }
  }
});

test("stopping Spark queues orders; replay after recovery counts every sale once", () => {
  const sim = pipeline();
  sim.submit(order, 10000);
  sim.replay();
  for (let i = 0; i < 4; i++) sim.tick("spark");
  const stage = (id) => sim.snapshot().find((s) => s.id === id);
  assert.equal(stage("kafka").count, 10000);
  assert.equal(stage("spark").pending, 2);
  assert.equal(stage("spark").count, 0);
  for (let i = 0; i < 6; i++) sim.tick();
  assert.equal(stage("metrics").count, 0);
  sim.tick();
  assert.equal(stage("metrics").revenue, 5000000);
  sim.tick();
  assert.equal(stage("metrics").revenue, 5000000);
  sim.submit({ ...order, status: "Refunded" }, 1);
  sim.replay();
  for (let i = 0; i < 12; i++) sim.tick();
  for (const row of sim.snapshot()) {
    assert.equal(row.revenue, 4999500);
    assert.equal(row.count, 10000);
    assert.equal(row.first.status, "Refunded");
  }
  assert.equal(sim.cost, 242);
});

test("street traffic stays separate from repeated bulk updates and speeds up at lunch", () => {
  const sim = pipeline();
  sim.submit(order);
  for (let i = 0; i < 14; i++) sim.tick("", true);
  assert.equal(sim.minutes, 750);
  assert.equal(sim.snapshot()[0].count, 5);
  assert.equal(sim.snapshot()[0].revenue, 2250);
  sim.submit(order, 10000);
  sim.submit({ ...order, status: "Cancelled" }, 10000);
  for (let i = 0; i < 14; i++) sim.tick();
  assert.equal(sim.snapshot().at(-1).revenue, 1750);
  assert.equal(sim.snapshot().at(-1).count, 10004);
});

test("midnight records the gap even if the dashboard later catches up", () => {
  const sim = pipeline();
  sim.submit(order);
  for (let i = 0; i < 60; i++) sim.tick("spark");
  for (let i = 0; i < 11; i++) sim.tick();
  assert.deepEqual(sim.close, { revenue: 0, gap: 500 });
  assert.equal(sim.snapshot().at(-1).revenue, 500);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { pipeline } from '../pipeline.js';
import { connectedLabs, order, stops } from '../stops.js';
import { labs } from '../labs.js';

test('each building has a playable mission, including all five full playgrounds', () => {
  assert.equal(stops.length, 12);
  for (const stop of stops) {
    const mission = (stop.url ? connectedLabs : labs)[stop.id];
    assert.ok(mission, stop.id);
    if (!stop.url) continue;
    for (const [a,b] of [[0,0],[1,0],[0,1],[1,1]]) {
      assert.equal(Boolean(mission.run(order,a,b).ok), Boolean(a && b), stop.id);
    }
  }
});

test('stopping Spark queues orders; replay after recovery counts every sale once', () => {
  const sim = pipeline();
  sim.submit(order, 10000);
  sim.replay();
  for (let i=0;i<4;i++) sim.tick('Spark');
  assert.deepEqual(sim.snapshot().map(s => s.count), [10000,10000,0,0]);
  assert.equal(sim.snapshot()[2].pending, 2);
  sim.tick();
  assert.equal(sim.snapshot()[3].count, 0);
  sim.tick();
  sim.tick();
  assert.equal(sim.snapshot()[3].revenue, 5000000);
  sim.submit({...order,status:'Refunded'},1);
  sim.replay();
  for (let i=0;i<4;i++) sim.tick();
  assert.equal(sim.snapshot()[3].revenue, 4999500);
  assert.equal(sim.snapshot()[3].count, 10000);
});

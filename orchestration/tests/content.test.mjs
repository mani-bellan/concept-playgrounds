import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { create } from '../content.js';

const receipt = Object.freeze({
  id: 'QB-1042', customer: 'Priya', city: 'Chennai', amount: 500,
  status: 'Delivered', count: 1, version: 1,
});
const { simulator, labs } = create(receipt);
const { run } = simulator;

test('an exhausted import blocks both branches; delay starts at failure', () => {
  const initial = run([0, 0, 0, 0]);
  assert.equal(initial.ok, false);
  assert.deepEqual(initial.rows.map(row => row[3]), ['Failed', 'Blocked', 'Blocked', 'Blocked']);
  const late = run([2, 0, 2, 1]);
  assert.deepEqual(late.rows.slice(0, 3).map(row => row[1]), ['09:00', '09:03', '09:06']);
  assert.equal(Object.fromEntries(late.stats).Confirmed, '09:14');
  assert.equal(late.ok, false);
});

test('the join waits for Check, whereas serial execution misses the deadline', () => {
  const dispatch = plan => run([1, 1, plan, 1]).rows.slice(2).map(row => row[1]);
  assert.deepEqual(dispatch(0), ['09:07', '09:07', '09:09', '09:11']);
  assert.deepEqual(dispatch(1), ['09:07', '09:10', '09:12', '09:14']);
  assert.deepEqual(dispatch(2), ['09:07', '09:07', '09:10', '09:12']);
});

test('only safe, on-time plans win; unused retry budget has no effect', () => {
  let settings = [[]];
  for (const [, ...options] of simulator.controls) {
    settings = settings.flatMap(prefix => options.map((_, index) => [...prefix, index]));
  }
  assert.deepEqual(settings.filter(indices => run(indices).ok), [[1, 1, 2, 1], [2, 1, 2, 1]]);
});

test('lost replies duplicate appended rows even when revenue is zero', () => {
  for (const status of ['Delivered', 'Cancelled', 'Refunded']) {
    const { simulator } = create({ ...receipt, status, city: 'Pune', amount: 750, count: 3 });
    const net = status === 'Delivered' ? 2250 : 0;
    for (const upsert of [0, 1]) {
      const result = simulator.run([1, 1, 2, upsert]);
      assert.deepEqual(Object.fromEntries(result.stats), {
        Confirmed: '09:13', 'Rows stored': upsert ? 1 : 2, 'Reported net': `₹${upsert ? net : net * 2}`,
      });
      assert.equal(result.ok, Boolean(upsert));
    }
  }
});

const python = code => execFileSync('python3', ['-I', '-c', code], { encoding: 'utf8' }).trim();
test('each standalone lab prints its advertised output', () => {
  const refunded = create({ ...receipt, status: 'Refunded' }).labs[2];
  for (const lab of [...labs, refunded]) assert.equal(python(lab.code), lab.expected, lab.title);
});

test('lab experiments reproduce the checkpoint answers', () => {
  assert.match(python(labs[0].code.replace('"Check", 3', '"Check", 1')), /Publish 4 5$/);
  assert.match(python(labs[1].code.replace('2, 2', '2, 4')), /2 09:05 open$/);
  assert.equal(python(labs[2].code.replace('t < start', 't <= start')), '1 750\n1 750');
});

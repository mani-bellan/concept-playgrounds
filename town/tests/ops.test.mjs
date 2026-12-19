import test from 'node:test';
import assert from 'node:assert/strict';
import {mount} from '../ops.js';

// Drive the public entry point without a browser or external DOM dependency.
function play(mode) {
  const saved = new Map();
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
    getItem: key => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
  }});
  const panel = {querySelector: () => null};
  const awards = [];
  const resume = () => mount({firstElementChild: panel}, mode, id => awards.push(id));
  resume();
  function click(action, i) {
    const selector = `data-action="${action}"` + (i == null ? '' : ` data-i="${i}"`);
    assert.ok(panel.innerHTML.includes(selector), `Missing ${selector}`);
    panel.onclick({target: {closest: () => ({dataset: {action, i: String(i)}})}});
  }
  return {panel, awards, resume, click};
}

test('all three cases require tracing, diagnosing and repairing; progress survives remounts', () => {
  const {panel, awards, click, resume} = play('incidents');
  const answers = [[1,0,2], [2,1,0], [0,2,1]];
  answers.forEach((solution, index) => {
    click('case', index);
    solution.forEach((correct, step) => {
      click('answer', (correct+1)%3);
      assert.match(panel.innerHTML, /Try again/);
      resume();
      assert.ok(panel.innerHTML.includes(`Step ${step+1} / 3`));
      assert.equal(awards.length, index);
      click('answer', correct);
    });
    assert.match(panel.innerHTML, /Case closed/);
  });
  resume();
  assert.deepEqual(awards, ['missing','duplicate','schema']);
  assert.match(panel.innerHTML, /3 of 3 solved/);
  click('retry');
  assert.match(panel.innerHTML, /Step 1/);
});

test('a team can clear a Saturday backlog on Sunday and win exactly on budget', () => {
  const {panel, awards, click, resume} = play('company');
  click('run');
  click('servers', 1);
  click('checks', 1);
  resume();
  assert.match(panel.innerHTML, /Run day 2 · ₹13,000/);
  click('run');
  click('engineer', 1);
  click('run');
  for (const option of ['engineer', 'checks', 'engineer']) {
    click('servers', 1);
    click(option, 1);
    click('run');
  }
  assert.match(panel.innerHTML, /400 waiting · 11 min lag · 92%/);
  assert.deepEqual(awards, []);
  click('servers', 2);
  click('checks', 1);
  click('run');
  resume();
  assert.match(panel.innerHTML, /Week won/);
  assert.match(panel.innerHTML, /₹0</);
  assert.match(panel.innerHTML, /0 waiting · 0 min lag · 94%/);
  assert.deepEqual(awards, ['company']);
  click('restart');
  assert.match(panel.innerHTML, /Run day 1 · ₹6,000/);
});

test('underprovisioning loses trust; overspending independently ends a replay', () => {
  const {panel, awards, click} = play('company');
  click('run');
  click('run');
  assert.match(panel.innerHTML, /500 waiting · 30 min lag · 80%/);
  click('run');
  assert.match(panel.innerHTML, /Lost customer trust/);
  click('restart');
  for (let day = 0; day < 5; day++) {
    click('servers', 2);
    click('engineer', 1);
    click('checks', 1);
    click('run');
  }
  assert.match(panel.innerHTML, /Out of budget/);
  assert.deepEqual(awards, []);
});

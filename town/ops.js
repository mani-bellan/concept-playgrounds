const cases = [
  {
    id: 'missing', title: 'The missing ₹50,000',
    alert: 'Pizza Palace sold 1,000 orders at ₹500 each. Finance sees only ₹4,50,000.',
    stages: [
      {
        evidence: [['Paid orders', '1,000'], ['Raw events', '1,000 distinct IDs'], ['Sales table', '900 rows'], ['Dashboard', '900 × ₹500']],
        question: 'Where do the first 100 orders disappear?',
        choices: [
          ['Between checkout and raw events', 'All 1,000 paid IDs reached raw storage. Look further downstream.'],
          ['Between raw events and the sales table'],
          ['In the dashboard calculation', '900 × ₹500 is exactly ₹4,50,000. Check the row count before the dashboard.'],
        ],
        finding: 'The sales job dropped 100 orders that still exist in raw storage.',
      },
      {
        evidence: [['Sales job cutoff', '21:00'], ['QB-1042 paid', '20:58'], ['QB-1042 received', '21:04'], ['Arrivals after cutoff', '100 paid orders']],
        question: 'Why is Priya’s paid order missing from tonight’s report?',
        choices: [
          ['The event arrived after the job ran'],
          ['The payment failed', 'The payment ledger shows a successful charge at 20:58.'],
          ['The app sent the wrong price', 'A price error would change the amount, not remove the row.'],
        ],
        finding: 'Payment time and arrival time differ. A fixed cutoff missed late events.',
      },
      {
        evidence: [['Raw storage', 'Complete'], ['Already counted', '900 IDs'], ['Late batch', '100 IDs · ₹50,000']],
        question: 'How do you repair sales without counting any order twice?',
        choices: [
          ['Add ₹50,000 to the dashboard', 'The total would look right but the sales table would still lack 100 IDs.'],
          ['Append all 1,000 events again', 'That would give you 1,900 rows. The first 900 already exist.'],
          ['Reprocess the window, merging by order ID'],
        ],
        finding: 'A backfill inserted only missing IDs. Revisit recent windows to catch future late arrivals.',
      },
    ],
    result: '1,000 distinct orders × ₹500 = ₹5,00,000. Finance and checkout agree.',
  },
  {
    id: 'duplicate', title: 'One pizza, two sales',
    alert: 'After a worker restart, sales jumped by ₹25,000. The kitchen saw no extra tickets.',
    stages: [
      {
        evidence: [['Paid orders', '1,000'], ['Sales rows', '1,050'], ['Distinct sales IDs', '1,000'], ['Price per order', '₹500']],
        question: 'What accounts for the extra ₹25,000?',
        choices: [
          ['A price increase', 'Prices stayed at ₹500. Compare rows with distinct IDs.'],
          ['50 new customers', 'There are still only 1,000 distinct paid orders.'],
          ['50 extra copies of existing sales'],
        ],
        finding: 'Counting rows instead of unique sales overstated revenue by 50 × ₹500.',
      },
      {
        evidence: [['19:00 · write', 'Batch 17 · QB-1042 + 49'], ['19:01 · crash', 'Last saved batch: 16'], ['19:02 · restart', 'Resume at batch 17'], ['19:03 · write', 'Batch 17 · QB-1042 + 49']],
        question: 'Why does Priya have two sales rows but only one payment?',
        choices: [
          ['She ordered twice', 'Both rows have the same order ID and the same batch number.'],
          ['The worker replayed a write before saving progress'],
          ['The kitchen printed a second ticket', 'The kitchen saw no extra tickets. Inspect the restart log.'],
        ],
        finding: 'At-least-once delivery can replay a batch when a crash interrupts checkpointing.',
      },
      {
        evidence: [['Sales contract', 'One row per order ID'], ['Retry policy', 'Replay unfinished batches'], ['Duplicate key', 'QB-1042']],
        question: 'Which repair stays correct on the next retry?',
        choices: [
          ['Deduplicate by ID, then upsert on that key'],
          ['Deduplicate by customer and price', 'Priya can order two ₹500 pizzas separately. Keep both legitimate IDs.'],
          ['Disable all retries', 'A crash before writing would then lose orders, and existing duplicates remain.'],
        ],
        finding: 'An idempotent write updates an existing order instead of inserting another copy.',
      },
    ],
    result: 'Batch 17 ran twice more in a test. Sales stayed at 1,000 rows and ₹5,00,000.',
  },
  {
    id: 'schema', title: 'The frozen menu',
    alert: 'New orders are coming in, but the sales dashboard froze just after the app release.',
    stages: [
      {
        evidence: [['Checkout', 'Live · 12:15'], ['Raw events', 'Live · 12:15'], ['Sales job', 'Failed · 12:01'], ['Dashboard refresh', 'OK · latest sale 12:00']],
        question: 'Which system should you inspect first?',
        choices: [
          ['The sales job logs'],
          ['Checkout availability', 'Checkout and raw events are both current. Where does fresh data stop?'],
          ['The dashboard timer', 'Refreshing a stale sales table only shows the same old data.'],
        ],
        finding: 'The dashboard refresh succeeded, but its upstream sales job failed.',
      },
      {
        evidence: [['Reader requires', 'amount · rupees'], ['11:59 · old app', 'amount: 500'], ['12:01 · QB-1042', 'amount_paise: 50000'], ['Job error', 'Missing field: amount']],
        question: 'What changed in the new event schema?',
        choices: [
          ['Only the field name', '50,000 rupees would be 100 times the menu price. Check the units too.'],
          ['The order ID disappeared', 'QB-1042 is present. The error names the missing field.'],
          ['Both field name and currency unit'],
        ],
        finding: 'The new producer sends paise, but the reader still expects rupees. 100 paise = ₹1.',
      },
      {
        evidence: [['Old phones', 'Still send amount'], ['New phones', 'Send amount_paise'], ['Blocked events', 'Retained in raw storage']],
        question: 'How do you restore both versions and catch up?',
        choices: [
          ['Replace amount with amount_paise everywhere', 'Old phones would break, and paise would be mistaken for rupees.'],
          ['Read both formats, convert paise to rupees and replay blocked events'],
          ['Default missing amounts to zero', 'That hides the failure while losing revenue from new phones.'],
        ],
        finding: 'A compatible reader normalizes both formats. Test both versions before the next release.',
      },
    ],
    result: 'Sales caught up to 12:15. Priya’s 50,000 paise appears as ₹500, just like an old-app order.',
  },
];

const order = 'QB-1042 · Priya · Chennai · ₹500 Margherita at Pizza Palace';
const num = n => n.toLocaleString('en-IN');
const rupees = n => `₹${num(n * 1000)}`;

function incidents(state, feedback) {
  const item = cases[state.index];
  const step = state.progress[state.index];
  const stage = item.stages[step];
  return `<header><small>Incident desk · ${state.progress.filter(s => s === 3).length} of 3 solved</small>
    <h1>Investigate an incident</h1></header>
    <div class="op-files">${cases.map((c, i) => `<button data-action="case" data-i="${i}" aria-pressed="${i === state.index}">
      <small>Case 0${i+1} · ${state.progress[i] === 3 ? '✓ Solved' : `${state.progress[i]}/3`}</small>${c.title}</button>`).join('')}</div>
    <div class="op-grid">
      <section class="op-dark"><small>${stage ? 'On call' : 'Case closed'} / 0${state.index + 1}</small>
        <h2>${item.title}</h2><p>${item.alert}</p><aside>${order}</aside>
        ${stage ? `<dl>${stage.evidence.map(([key, value]) => `<div><dt>${key}</dt><dd>${value}</dd></div>`).join('')}</dl>` : ''}
      </section>
      <section class="op-paper">
        ${step ? `<ol>${item.stages.slice(0, step).map(s => `<li>${s.finding}</li>`).join('')}</ol>` : ''}
        ${stage ? `<small>Step ${step+1} / 3 · ${['Trace', 'Diagnose', 'Repair'][step]}</small>
          <h2>${stage.question}</h2>
          ${stage.choices.map(([label], i) => `<button class="op-choice" data-action="answer" data-i="${i}"><b>${'ABC'[i]}</b>${label}</button>`).join('')}
          ${feedback ? `<aside class="op-warn" role="status">${feedback} Try again.</aside>` : ''}` :
          `<small>✓ Verified</small><h2>${item.result}</h2>
          <button class="op-primary" data-action="case" data-i="${(state.index+1)%3}">Next case →</button>
          <button data-action="retry">Investigate again</button>`}
      </section>
    </div>`;
}

// Costs in thousands of rupees. Each day is one hour of peak traffic.
const week = [
  [900, 'Opening lunch', ''], [1500, 'Coupon retries', 'checks'],
  [1300, 'Worker restart', 'engineer'], [2000, 'Network outage', 'engineer'],
  [1750, 'App schema change', 'checks'], [2600, 'Festival outage', 'engineer'],
  [2200, 'Weekend replays', 'checks'],
];
const options = [
  ['servers', 'Extra servers', 4, '+800 orders per server', 2],
  ['engineer', 'On-call engineer', 5, '+400 orders and covers outages', 1],
  ['checks', 'Data checks', 3, 'Catch duplicates and schema changes', 1],
];
const empty = () => ({servers: 0, engineer: 0, checks: 0});
const initial = {cash: 90, reliability: 100, queue: 0};

function simulate(previous, plan, day) {
  const [orders, , risk] = week[day];
  const cost = 6 + options.reduce((sum, [key, , price]) => sum + price * plan[key], 0);
  const capacity = 1000 + plan.servers * 800 + plan.engineer * 400;
  const queue = Math.max(0, previous.queue + orders - capacity);
  const lag = Math.ceil(queue / capacity * 60);
  const exposed = risk && !plan[risk];
  const change = (exposed ? -12 : 0) + (queue ? -8 : 0);
  const reliability = Math.min(100, previous.reliability + (change || 2));
  const cash = previous.cash - cost;
  const status = cash < 0 ? 'Out of budget' : reliability < 70 ? 'Lost customer trust' :
    day < week.length - 1 ? '' : queue ? 'Unfinished orders' : reliability < 90 ? 'Reliability target missed' : 'Week won';
  return {cash, cost, capacity, queue, lag, reliability, status,
    note: exposed ? (risk === 'checks' ? 'Bad data published' : 'Outage unresolved') : risk ? 'Incident covered' : 'No incident'};
}

function company(state) {
  const {plans, draft} = state;
  const history = [];
  for (const plan of plans) history.push(simulate(history.at(-1) || initial, plan, history.length));
  const last = history.at(-1) || initial;
  const day = history.length;
  const today = week[day];
  const next = !last.status && simulate(last, draft, day);
  const won = last.status === 'Week won';
  return `<header><small>Company mode · Pizza Palace</small><h1>Run the data team</h1>
    <p>Finish seven days on ₹90,000 with no backlog and at least 90% reliability. Below 70% or over budget ends the run.</p></header>
    <div class="op-grid">
      <section class="op-dark">
        <small>${last.status ? 'Final balance' : `Day ${day+1} / 7 · Available`}</small><h2 class="op-total">${rupees(last.cash)}</h2>
        <div class="op-stats"><div>Reliability<strong>${last.reliability}%</strong></div><div>Backlog<strong>${num(last.queue)}</strong></div><div>Freshness<strong>${last.lag ? `${last.lag}m late` : 'Live'}</strong></div></div>
        <h3>Orders per peak hour</h3>
        <div class="op-chart">${week.map(([count], i) => `<div class="${i < day ? 'op-done' : i === day && next ? 'op-now' : ''}">${num(count)}<span style="height:${count/26}px"></span>${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i]}</div>`).join('')}</div>
        <aside>${order}</aside>
        <p>Each late day costs 8 reliability points. An uncovered incident costs 12. A clean day restores 2.</p>
      </section>
      <section class="op-paper">${next ? `
        <small>Today · ${today[1]}</small><h2>${num(today[0])} orders${last.queue ? ` + ${num(last.queue)} waiting` : ''}</h2>
        <p>${today[2] === 'engineer' ? 'An engineer can keep the pipeline online.' : today[2] ? 'Enable checks to keep bad rows out of sales.' : 'No known risks today.'} Base team: ₹6,000 for 1,000 orders. Extras last one day.</p>
        ${options.map(([key, name, price, effect, max]) => `<div class="op-option"><div><strong>${name} · ${rupees(price)}</strong><br>${effect}</div>
          <div>${Array.from({length:max+1}, (_, i) => `<button data-action="${key}" data-i="${i}" aria-label="${name}: ${i}" aria-pressed="${draft[key] === i}">${max === 1 ? (i ? 'On' : 'Off') : i}</button>`).join('')}</div></div>`).join('')}
        <aside class="${next.queue || next.status && next.status !== 'Week won' || next.reliability < last.reliability ? 'op-warn' : 'op-good'}" aria-live="polite">
          <strong>${num(next.capacity)} capacity · ${next.lag ? `${next.lag}m late` : 'Live'} · ${next.reliability}% reliable</strong><br>
          ${next.note} · ${rupees(next.cash)} left${next.cash < (6-day)*6 ? ' · Not enough for base costs' : ''}</aside>
        <button class="op-primary" data-action="run">Run day ${day+1} · ${rupees(next.cost)} →</button>` : `
        <small>${won ? '✓ Contract renewed' : `Run ended · Day ${day}`}</small><h2>${last.status}</h2>
        <p>${won ? 'The dashboard is current and finance can close the week on budget.' : last.cash < 0 ? 'Reserve ₹6,000 for every remaining day before buying extras.' : last.queue ? 'Unprocessed orders carry over. Rent enough capacity to clear them before Sunday ends.' : 'Match engineers to outages and data checks to bad events. Keep up with incoming orders to rebuild trust.'}</p>
        <button class="op-primary" data-action="restart">Play again ↻</button>`}
        ${day && next ? '<button data-action="restart">Start over</button>' : ''}
      </section>
    </div>
    ${day ? `<section class="op-paper op-log"><h3>Daily report</h3>${history.map((r,i) => `<div>Day ${i+1} · ${r.note} · ${rupees(r.cost)} spent · ${num(r.queue)} waiting · ${r.lag} min lag · ${r.reliability}% reliable</div>`).reverse().join('')}</section>` : ''}`;
}

function fresh(mode) {
  return mode === 'company' ? {plans: [], draft: empty()} : {index: 0, progress: [0, 0, 0]};
}

function load(mode, key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (mode === 'company') {
      if (Array.isArray(saved.plans) && saved.plans.length <= week.length &&
          [...saved.plans, saved.draft].every(p => options.every(([k,,,,max]) => Number.isInteger(p[k]) && p[k] >= 0 && p[k] <= max))) return saved;
    } else if (Number.isInteger(saved.index) && cases[saved.index] && Array.isArray(saved.progress) &&
        saved.progress.length === cases.length && saved.progress.every(i => Number.isInteger(i) && i >= 0 && i <= 3)) return saved;
  } catch { /* Storage may be unavailable or corrupt. */ }
  return fresh(mode);
}

export function mount(root, mode, award) {
  const key = `datatown.ops.v1.${mode}`;
  let state = load(mode, key);
  root.innerHTML = '<div class="ops"></div>';
  const panel = root.firstElementChild;
  function render(feedback) {
    panel.innerHTML = mode === 'company' ? company(state) : incidents(state, feedback);
  }
  panel.onclick = event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const {action, i} = button.dataset;
    let won, feedback;
    if (mode === 'incidents') {
      const {index, progress} = state;
      if (action === 'case') state.index = Number(i);
      if (action === 'retry') progress[index] = 0;
      if (action === 'answer') {
        const item = cases[index];
        feedback = item.stages[progress[index]].choices[i][1];
        if (!feedback && ++progress[index] === item.stages.length) won = item.id;
      }
    } else if (action === 'restart') {
      state = fresh(mode);
    } else if (action === 'run') {
      state.plans.push(state.draft);
      state.draft = empty();
      const result = state.plans.reduce(simulate, initial);
      if (result.status === 'Week won') won = 'company';
    } else {
      state.draft[action] = Number(i);
    }
    try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* Continue in memory. */ }
    render(feedback);
    panel.querySelector(`[data-action="${action}"][data-i="${i}"]`)?.focus({preventScroll: true});
    if (won) award(won);
  };
  render();
}

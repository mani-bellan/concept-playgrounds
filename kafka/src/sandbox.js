// The Sandbox: a live topic you can produce to, partition, and consume with a group.
// The same engine runs the small live view on the home page.
import { partitionFor, rangeAssign } from "./kafka.js";
import { seg, esc, keyColor } from "./ui.js";
import { toast } from "./progress.js";
import { createJourney } from "./journey.js";

const $ = (sel) => document.querySelector(sel);
const TICK = 250; // ms
const SHOW = 14; // messages shown per partition
const CITIES = [["Mumbai", 6], ["Delhi", 2], ["Pune", 1], ["Chennai", 1]];

// Deterministic "random" so the demo is the same for everyone.
function rng(seed) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

export function createSim(el, opts = {}) {
  const compact = !!opts.compact;
  const s = { partitions: 3, consumers: compact ? 2 : 2, key: "order", rate: 4, capacity: 3, running: true, ...opts.start };
  const rand = rng(7);
  let logs, committed, budget, produced, consumed, nextId, carry, rr, timer;
  let painted = [];
  const reset = () => {
    logs = Array.from({ length: s.partitions }, () => ({ end: 0, recent: [] }));
    committed = Array(s.partitions).fill(0);
    budget = {};
    produced = consumed = carry = rr = 0;
    nextId = 1001;
  };
  reset();
  const members = () => Array.from({ length: s.consumers }, (_, i) => `c${i + 1}`);

  function produceOne() {
    const id = `o-${nextId++}`;
    let r = rand() * 10;
    const city = CITIES.find(([, w]) => (r -= w) < 0)[0];
    const key = s.key === "order" ? id : s.key === "city" ? city : null;
    const p = key == null ? rr++ % s.partitions : partitionFor(key, s.partitions);
    const log = logs[p];
    log.recent.push({ id, city, key, offset: log.end++ });
    if (log.recent.length > SHOW) log.recent.shift();
    produced++;
  }

  function step() {
    carry += (s.rate * TICK) / 1000;
    while (carry >= 1) {
      produceOne();
      carry--;
    }
    const assign = rangeAssign(s.partitions, members());
    for (const [m, owned] of Object.entries(assign)) {
      budget[m] = (budget[m] || 0) + (s.capacity * TICK) / 1000;
      let turned = true;
      while (budget[m] >= 1 && turned) {
        turned = false;
        for (const p of owned) {
          if (budget[m] < 1) break;
          if (committed[p] < logs[p].end) {
            committed[p]++;
            consumed++;
            budget[m]--;
            turned = true;
          }
        }
      }
      if (!owned.some((p) => committed[p] < logs[p].end)) budget[m] = Math.min(budget[m], 1);
    }
  }

  function paint() {
    const assign = rangeAssign(s.partitions, members());
    const owner = (p) => Object.keys(assign).find((m) => assign[m].includes(p));
    const lag = logs.map((l, p) => l.end - committed[p]);
    const total = lag.reduce((a, b) => a + b, 0);
    const lanes = logs
      .map((l, p) => {
        const cells = l.recent
          .map((m) => `<span class="cell keyed${m.offset < committed[p] ? " read" : ""}${m.offset >= (painted[p] ?? 0) ? " new" : ""}" style="--c:${keyColor(m.key === m.city ? CITIES.findIndex(([c]) => c === m.city) : Number(m.id.slice(2)))}" title="${esc(`${m.id} · ${m.city} · key ${m.key ?? "none"} · offset ${m.offset}`)}">${m.offset}</span>`)
          .join("");
        return `<div class="lane"><span class="lane-name num">P${p}</span><div class="cells live">${cells || '<span class="empty">empty</span>'}</div><span class="end num${lag[p] > 20 ? " hot" : ""}">lag ${lag[p]}</span><span class="owner num">→ ${owner(p) ?? "none"}</span></div>`;
      })
      .join("");
    el.querySelector(".sim-lanes").innerHTML = lanes;
    painted = logs.map((l) => l.end); // only messages added after this paint animate in
    const boards = el.querySelector(".sim-boards");
    if (boards) boards.innerHTML = `<div class="board"><div class="lab">Produced</div><div class="val num">${produced}</div></div><div class="board"><div class="lab">Consumed</div><div class="val num">${consumed}</div></div><div class="board${total > 30 ? " you" : ""}"><div class="lab">Total lag</div><div class="val num">${total}</div></div>`;
    const cons = el.querySelector(".sim-consumers");
    if (cons)
      cons.innerHTML =
        Object.entries(assign)
          .map(([m, owned]) => {
            // Load from the traffic each partition has really had, so a skewed key shows up here.
            const load = owned.reduce((n, p) => n + (produced ? logs[p].end / produced : 1 / s.partitions), 0) * s.rate;
            return `<div class="consumer ${owned.length === 0 ? "idle" : load > s.capacity ? "over" : "fine"}"><b class="num">${m}</b><span>${owned.length ? owned.map((p) => `P${p}`).join(" ") : "idle"}</span><span class="num">${load.toFixed(1)}/${s.capacity} per s</span></div>`;
          })
          .join("") || '<p class="hint-text small">No consumers: lag grows on every partition.</p>';
  }

  function controls() {
    if (compact) return "";
    const step = (key, label, lo, hi, note = "") => `<div class="stepper"><span class="small-label">${label}</span><button class="icon-btn" data-act="dec" data-arg="${key}" ${s[key] <= lo ? "disabled" : ""} aria-label="Fewer ${label}" ${note ? `title="${note}"` : ""}>−</button><b class="num">${s[key]}</b><button class="icon-btn" data-act="inc" data-arg="${key}" ${s[key] >= hi ? "disabled" : ""} aria-label="More ${label}">+</button></div>`;
    return `
      <div class="controls wrap">
        ${step("partitions", "Partitions", s.partitions, 6, "Partitions can't be removed. Use Start over.")}
        ${step("consumers", "Consumers", 0, 6)}
        <div><span class="small-label">Key</span>${seg("key", [["none", "No key"], ["order", "Order ID"], ["city", "City (skewed)"]], s.key)}</div>
      </div>
      <div class="controls wrap">
        <label class="slider"><span class="small-label">Orders per second <b class="num" data-out="rate">${s.rate}</b></span><input type="range" min="1" max="12" value="${s.rate}" data-in="rate" /></label>
        <label class="slider"><span class="small-label">Each consumer handles <b class="num" data-out="capacity">${s.capacity}</b>/s</span><input type="range" min="1" max="6" value="${s.capacity}" data-in="capacity" /></label>
        <button class="btn small ghost" data-act="pause">${s.running ? "Pause" : "Play"}</button>
        <button class="btn small ghost" data-act="crash">Crash a consumer</button>
        <button class="btn small ghost" data-act="reset">Start over</button>
      </div>`;
  }

  function python() {
    const key = s.key === "order" ? 'order["id"]' : s.key === "city" ? 'order["city"]' : "None";
    return `# Producer
from confluent_kafka import Producer, Consumer
import json

p = Producer({"bootstrap.servers": "localhost:9092"})
p.produce("orders", key=${key}, value=json.dumps(order))
p.flush()

# Consumer: start this ${s.consumers} time${s.consumers === 1 ? "" : "s"} (the topic has ${s.partitions} partition${s.partitions === 1 ? "" : "s"})
c = Consumer({"bootstrap.servers": "localhost:9092", "group.id": "kitchen-screen"})
c.subscribe(["orders"])
while True:
    msg = c.poll(1.0)
    if msg: print(msg.partition(), msg.offset(), msg.value())`;
  }

  function layout() {
    el.innerHTML = `
      ${controls()}
      <div class="sim-lanes"></div>
      ${compact ? "" : `<p class="small-label pad">Consumer group "kitchen-screen"</p><div class="consumers sim-consumers"></div><div class="boards sim-boards" style="--n:3"></div>
      <details class="sql"><summary>Show the Python</summary><pre>${esc(python())}</pre></details>`}`;
    paint();
  }

  el.onclick = (e) => {
    const b = e.target.closest("[data-act],[data-seg]");
    if (!b || b.disabled) return;
    const a = b.dataset.act;
    const k = b.dataset.arg;
    if (b.dataset.seg === "key") s.key = b.dataset.v;
    else if (a === "inc" && k === "partitions") {
      s.partitions++;
      logs.push({ end: 0, recent: [] });
      committed.push(0);
      toast("Partition added", "Keys now hash over " + s.partitions + " partitions, so many move.");
    } else if (a === "dec" && k === "partitions") return;
    else if (a === "inc" || a === "dec") {
      s[k] += a === "inc" ? 1 : -1;
      if (k === "consumers") toast("Rebalance", `${s.consumers} consumer${s.consumers === 1 ? "" : "s"} now share ${s.partitions} partitions.`);
    } else if (a === "crash" && s.consumers > 0) {
      s.consumers--;
      toast("Consumer crashed", `Rebalanced: its partitions moved to the other ${s.consumers}. Offsets were committed, so nothing is lost.`);
    } else if (a === "pause") s.running = !s.running;
    else if (a === "reset") {
      Object.assign(s, { partitions: 3, consumers: 2, key: "order", rate: 4, capacity: 3, running: true });
      reset();
    }
    layout();
  };
  el.oninput = (e) => {
    const k = e.target.dataset.in;
    if (!k) return;
    s[k] = Number(e.target.value);
    el.querySelector(`[data-out="${k}"]`).textContent = s[k];
    el.querySelector(".sql pre").textContent = python();
  };

  layout();
  // Warm up so the view starts with messages in flight.
  for (let i = 0; i < 24; i++) step();
  paint();
  timer = setInterval(() => {
    if (!el.isConnected || el.closest(".view:not(.active)")) return;
    if (!s.running) return;
    step();
    paint();
  }, TICK);
  return () => clearInterval(timer);
}

let mounted = false;
export function renderSandbox() {
  if (mounted) return;
  mounted = true;
  $("#view-sandbox").innerHTML = `
    <div class="page-head">
      <p class="kicker">Sandbox</p>
      <h1 class="h1-sm">A live topic. <span class="hi">Break it, then fix it.</span></h1>
      <p class="lede">First follow a single order from the producer to a consumer, step by step. Then turn on the traffic: each square is a message with its offset, and faded ones are read and committed. Try a skewed key, more orders than the group can handle, or crashing a consumer.</p>
    </div>
    <section class="scene" id="journey">
      <div class="scene-head"><span class="tag">Follow one message</span><h2>Send one order and watch every step it takes.</h2></div>
      <div id="journey-sim"></div>
    </section>
    <section class="scene">
      <div class="scene-head"><span class="tag">Live topic</span><h2>Now turn on the traffic.</h2></div>
      <div id="sandbox-sim" class="sim"></div>
    </section>
    <div class="cta"><a class="btn" href="#labs">Run this for real in Python →</a></div>`;
  createJourney($("#journey-sim"));
  createSim($("#sandbox-sim"));
}

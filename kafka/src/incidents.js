// The Incidents tab: a list, and one incident at a time (make your call, then fix it in the simulator).
import { incidents } from "./data.js";
import { chapters } from "./chapters.js";
import { placeAll, partitionFor, lagAfter, rangeAssign, startOffset, runPayments } from "./kafka.js";
import { progress, closeIncident, onChange } from "./progress.js";
import { guessBlock, seg, esc, keyColor } from "./ui.js";

const $ = (sel) => document.querySelector(sel);
const root = () => $("#view-incidents");

export function renderIncidents() {
  const done = Object.keys(progress.incidents).length;
  root().innerHTML = `
    <div class="page-head">
      <p class="kicker">Incidents</p>
      <h1 class="h1-sm">Eight things that break at QuickBite. <span class="hi">You're on call.</span></h1>
      <p class="lede">Make your call, then fix it in the simulator. Every incident is something data teams really hit. ${done} of ${incidents.length} resolved.</p>
    </div>
    <div class="case-grid">${incidents
      .map((c) => {
        const p = progress.incidents[c.id];
        return `<a class="case-card${p ? " closed" : ""}" href="#incidents/${c.id}">
          <span class="case-no num">${c.id}</span>
          <strong>${c.title}</strong>
          <span class="case-ch">${chapters[c.chapter - 1].title}</span>
          <span class="case-st">${p ? `<span class="pill ok">Resolved · ${p.points} pts</span>` : '<span class="pill">Open</span>'}</span>
        </a>`;
      })
      .join("")}</div>`;
}

let state;

export function openIncident(id) {
  const c = incidents.find((x) => x.id === id);
  if (!c) return renderIncidents();
  const done = progress.incidents[c.id];
  state = { c, guessed: !!done, rightFirst: null, hints: 0, solved: !!done };
  const i = incidents.indexOf(c);
  const next = incidents[i + 1];
  root().innerHTML = `
    <a class="back" href="#incidents">← All incidents</a>
    <section class="scene case">
      <div class="scene-head">
        <span class="tag">Incident ${c.id} · ${c.title}</span>
        <h2>${c.story}</h2>
      </div>
      <div class="guess" id="inc-guess"></div>
      <div class="hint-row"><button class="link-btn" id="hint-btn">Need a hint? (costs 1 point)</button><p class="hint" id="hint" hidden>${c.hint}</p></div>
      <div id="sim" class="sim"></div>
      <div class="verdict" id="verdict" aria-live="polite"></div>
      <details class="sql"><summary>Show the Python</summary><pre>${esc(c.python)}</pre></details>
    </section>
    <div class="case-nav">
      <a class="btn ghost" href="#course/${c.chapter}">← Chapter ${c.chapter}</a>
      ${next ? `<a class="btn" href="#incidents/${next.id}">Incident ${next.id} →</a>` : '<a class="btn" href="#labs">Try it on real Kafka →</a>'}
    </div>`;

  guessBlock($("#inc-guess"), c.guess.q, c.guess.options, c.guess.answer, c.guess.explain, (right) => {
    state.guessed = true;
    state.rightFirst = right;
    check();
  }, done ? c.guess.answer : null);
  $("#hint-btn").onclick = () => {
    if ($("#hint").hidden && !state.solved) state.hints++;
    $("#hint").hidden = false;
    $("#hint-btn").hidden = true;
  };
  SIMS[c.sim]($("#sim"), c, (ok) => {
    state.solved = ok || !!progress.incidents[c.id];
    check();
  });
  check();
}

function check() {
  const { c } = state;
  const v = $("#verdict");
  if (!v) return;
  const done = progress.incidents[c.id];
  if (state.solved && (state.guessed || done)) {
    if (!done) closeIncident(c.id, state.rightFirst, state.hints);
    const p = progress.incidents[c.id];
    v.innerHTML = `<span class="stamp slam">RESOLVED · ${p.points} PTS</span><span class="hint-text">${c.win}</span>`;
  } else if (state.solved) {
    v.innerHTML = `<span class="hint-text">Fixed. Now make your call above to close the incident.</span>`;
  } else {
    v.innerHTML = state.guessed ? `<span class="hint-text">Now fix it in the simulator.</span>` : "";
  }
}

/* Shared pieces */

const cell = (label, cls = "", style = "", title = "") => `<span class="cell ${cls}" style="${style}"${title ? ` title="${esc(title)}"` : ""}>${label}</span>`;
const lane = (name, cells, extra = "") => `<div class="lane"><span class="lane-name num">${name}</span><div class="cells">${cells}</div>${extra}</div>`;
const status = (items) => `<ul class="checks">${items.map(([ok, text]) => `<li class="${ok ? "ok" : "no"}">${ok ? "✓" : "✗"} ${text}</li>`).join("")}</ul>`;

function bind(el, handlers) {
  el.onclick = (e) => {
    const b = e.target.closest("[data-seg],[data-act]");
    if (!b || b.disabled) return;
    const h = handlers[b.dataset.seg || b.dataset.act];
    if (h) h(b.dataset.v ?? b.dataset.arg, b);
  };
}

/* One simulator per kind of incident */

const SIMS = {
  // 01: move the loader's offset back and replay.
  replay(el, c, solved) {
    let to = c.size;
    let replayed = null;
    const paint = () => {
      const cells = Array.from({ length: c.size }, (_, o) => {
        const bad = o >= c.badFrom;
        const again = replayed != null && o >= replayed;
        const fixed = bad && again;
        const dup = !bad && again;
        const cls = fixed ? "good" : dup ? "dup" : bad ? "bad" : "good";
        return cell(o, `${cls}${o === to ? " cursor" : ""}`, "", fixed ? "reloaded" : dup ? "loaded twice" : bad ? "mangled" : "loaded");
      }).join("");
      const lost = replayed == null ? 0 : Math.max(0, replayed - c.badFrom);
      const dups = replayed == null ? 0 : Math.max(0, c.badFrom - replayed);
      el.innerHTML = `
        <p class="small-label">orders · partition 0 · loader's committed offset: <b class="num">${replayed ?? c.size}</b></p>
        ${lane("P0", cells, `<span class="end num">end ${c.size}</span>`)}
        <div class="legend"><span><i class="lg good"></i>Loaded correctly</span><span><i class="lg bad"></i>Mangled by the bug</span><span><i class="lg dup"></i>Loaded twice</span></div>
        <div class="controls">
          <label class="small-label" for="off">Reset the loader to offset <b class="num" id="off-v">${to}</b></label>
          <input type="range" id="off" min="0" max="${c.size}" value="${to}" />
          <button class="btn small" data-act="replay">Replay from here</button>
        </div>
        ${replayed == null ? "" : status([[lost === 0, lost ? `Offsets ${c.badFrom}–${replayed - 1} are still mangled` : "Every mangled order was reloaded"], [dups === 0, dups ? `${dups} good orders were loaded twice` : "No order was loaded twice"]])}`;
      el.querySelector("#off").oninput = (e) => {
        to = Number(e.target.value);
        el.querySelector("#off-v").textContent = to;
        el.querySelectorAll(".cell").forEach((x, o) => x.classList.toggle("cursor", o === to));
      };
    };
    bind(el, {
      replay() {
        replayed = to;
        paint();
        solved(replayed === c.badFrom);
      },
    });
    paint();
  },

  // 02: choose a key so each order stays in one partition, without a hot partition.
  keys(el, c, solved) {
    let pick = c.start;
    const orders = [...new Set(c.events.map((e) => e.order))];
    const paint = () => {
      const k = c.keys.find((x) => x.id === pick);
      const logs = placeAll(c.events, c.partitions, k.of);
      const where = Object.fromEntries(orders.map((o) => [o, new Set(logs.flatMap((l, p) => (l.some((m) => m.order === o) ? [p] : [])))]));
      const together = orders.every((o) => where[o].size === 1);
      const busiest = Math.max(...logs.map((l) => l.length)) / c.events.length;
      const ok = together && busiest <= c.maxShare;
      el.innerHTML = `
        <div class="controls"><span class="small-label">Message key</span>${seg("key", c.keys.map((x) => [x.id, x.label]), pick)}</div>
        <p class="small-label">order-events · ${c.partitions} partitions</p>
        ${logs.map((l, p) => lane(`P${p}`, l.map((m) => cell(`${m.type[0].toUpperCase()}<small>${m.order.slice(-2)}</small>`, "keyed", `--c:${keyColor(orders.indexOf(m.order))}`, `${m.order} ${m.type} · key ${m.key ?? "none"} · offset ${m.offset}`)).join("") || '<span class="empty">empty</span>', `<span class="end num">${Math.round((l.length / c.events.length) * 100)}%</span>`)).join("")}
        <div class="legend">${orders.map((o, i) => `<span><i class="lg" style="background:${keyColor(i)}"></i>${o} (${c.events.find((e) => e.order === o).restaurant})</span>`).join("")}<span>C = created · P = paid · D = delivered</span></div>
        ${status([[together, together ? "Each order's events share one partition" : `Split orders: ${orders.filter((o) => where[o].size > 1).join(", ")}`], [busiest <= c.maxShare, `Busiest partition carries ${Math.round(busiest * 100)}% (limit ${c.maxShare * 100}%)`]])}`;
      solved(ok);
    };
    bind(el, { key: (v) => ((pick = v), paint()) });
    paint();
  },

  // 03: find the keys whose partition changed when the partition count went up.
  rehash(el, c, solved) {
    let view = c.from;
    let marked = new Set();
    let result = null;
    const moved = c.keys.filter((k) => partitionFor(k, c.from) !== partitionFor(k, c.to));
    const paint = () => {
      const lanes = Array.from({ length: view }, (_, p) =>
        lane(`P${p}`, c.keys.filter((k) => partitionFor(k, view) === p).map((k) => `<button class="chip${marked.has(k) ? " marked" : ""}" data-act="mark" data-arg="${k}" style="--c:${keyColor(c.keys.indexOf(k))}">${k}</button>`).join("") || '<span class="empty">empty</span>'),
      ).join("");
      el.innerHTML = `
        <div class="controls"><span class="small-label">Show the topic with</span>${seg("n", [[c.from, `${c.from} partitions (before)`], [c.to, `${c.to} partitions (after)`]], view)}</div>
        ${lanes}
        <p class="hint-text small">Click each key that changed partition. Marked: ${marked.size}.</p>
        <button class="btn small" data-act="submit"${marked.size ? "" : " disabled"}>Check my answer</button>
        ${result ? status(result) : ""}`;
    };
    bind(el, {
      n: (v) => ((view = Number(v)), paint()),
      mark(k) {
        marked.has(k) ? marked.delete(k) : marked.add(k);
        result = null;
        paint();
      },
      submit() {
        const missed = moved.filter((k) => !marked.has(k));
        const extra = [...marked].filter((k) => !moved.includes(k));
        result = [[missed.length === 0, missed.length ? `You missed ${missed.length} key${missed.length > 1 ? "s" : ""} that moved` : `Found all ${moved.length} keys that moved`], [extra.length === 0, extra.length ? `${extra.join(", ")} kept ${extra.length > 1 ? "their" : "its"} partition` : "No false alarms"]];
        paint();
        solved(!missed.length && !extra.length);
      },
    });
    paint();
  },

  // 04 and 05: scale a consumer group and watch lag.
  groups(el, c, solved) {
    const s = { partitions: c.partitions, ...c.start };
    let t = 0;
    let timer;
    const paint = () => {
      const r = lagAfter({ partitions: s.partitions, consumers: s.consumers, rate: c.rate, capacity: c.capacity, seconds: t });
      const owner = (p) => Object.keys(r.assign).find((id) => r.assign[id].includes(p));
      const maxLag = 120;
      const lanes = Array.from({ length: s.partitions }, (_, p) => {
        const lag = r.lag[p];
        return `<div class="glane"><span class="lane-name num">P${p}</span><div class="lagbar"><span style="width:${Math.min(100, (lag / maxLag) * 100)}%" class="${r.growth[p] > 0 ? "grow" : ""}"></span></div><span class="num lagnum">${Math.round(lag)}</span><span class="owner num">→ ${owner(p) ?? "none"}</span></div>`;
      }).join("");
      const cons = Object.keys(r.assign)
        .map((id) => {
          const over = r.load[id] > c.capacity;
          const idle = r.assign[id].length === 0;
          return `<div class="consumer${over ? " over" : idle ? " idle" : " fine"}"><b class="num">${id}</b><span>${idle ? "idle" : r.assign[id].map((p) => `P${p}`).join(" ")}</span><span class="num">${r.load[id].toFixed(1)}/${c.capacity} per s</span></div>`;
        })
        .join("");
      const ok = c.goal(r, s);
      const ctrl = (key, label, [lo, hi]) => `<div class="stepper"><span class="small-label">${label}</span><button class="icon-btn" data-act="dec" data-arg="${key}" ${s[key] <= lo ? "disabled" : ""} aria-label="Fewer ${label}">−</button><b class="num">${s[key]}</b><button class="icon-btn" data-act="inc" data-arg="${key}" ${s[key] >= hi ? "disabled" : ""} aria-label="More ${label}">+</button></div>`;
      el.innerHTML = `
        <div class="controls">
          ${ctrl("consumers", "Consumers", c.controls.consumers)}
          ${c.controls.partitions ? `<span class="small-label">Partitions</span>${seg("partitions", c.controls.partitions.map((n) => [n, n]), s.partitions)}` : ""}
          <span class="clock num">${c.rate} orders/s · t = ${t}s</span>
        </div>
        <p class="small-label">Lag per partition (messages waiting)</p>
        ${lanes}
        <p class="small-label pad">Consumers in the group</p>
        <div class="consumers">${cons}</div>
        ${status([[r.keepsUp, r.keepsUp ? "Lag is flat: the group keeps up" : "Lag is growing on " + r.growth.flatMap((g, p) => (g > 0 ? [`P${p}`] : [])).join(", ")], [r.idle.length === 0, r.idle.length ? `${r.idle.length} consumer${r.idle.length > 1 ? "s are" : " is"} idle` : "No idle consumers"]])}
        <p class="hint-text small">Goal: ${c.goalText}</p>`;
      return ok;
    };
    const restart = () => {
      t = 0;
      solved(paint());
    };
    bind(el, {
      inc: (k) => ((s[k] = s[k] + 1), restart()),
      dec: (k) => ((s[k] = s[k] - 1), restart()),
      partitions: (v) => ((s.partitions = Number(v)), restart()),
    });
    restart();
    clearInterval(groupsTimer);
    // Each tick only moves the lag bars, so buttons aren't replaced under the pointer.
    groupsTimer = timer = setInterval(() => {
      if (!el.isConnected) return clearInterval(timer);
      if (t >= 60) return;
      t++;
      const r = lagAfter({ partitions: s.partitions, consumers: s.consumers, rate: c.rate, capacity: c.capacity, seconds: t });
      el.querySelector(".clock").textContent = `${c.rate} orders/s · t = ${t}s`;
      el.querySelectorAll(".glane").forEach((g, p) => {
        g.querySelector(".lagbar span").style.width = `${Math.min(100, (r.lag[p] / 120) * 100)}%`;
        g.querySelector(".lagnum").textContent = Math.round(r.lag[p]);
      });
    }, 400);
  },

  // 06: two apps, one topic. Pick Analytics' group.id.
  teams(el, c, solved) {
    let group = c.start;
    const logs = placeAll(c.orders.map((o) => ({ o })), c.partitions, (m) => m.o);
    const paint = () => {
      const groups = {};
      for (const m of c.members) {
        const g = m.app === "Analytics" ? group : "fraud";
        (groups[g] ||= []).push(m.id);
      }
      const owned = {};
      for (const ids of Object.values(groups)) Object.assign(owned, rangeAssign(c.partitions, ids));
      const sees = (app) => c.members.filter((m) => m.app === app).reduce((n, m) => n + owned[m.id].reduce((k, p) => k + logs[p].length, 0), 0);
      const fraud = sees("Fraud");
      const analytics = sees("Analytics");
      el.innerHTML = `
        <div class="controls"><span class="small-label">Analytics' group.id</span>${seg("group", [["fraud", '"fraud" (copied)'], ["analytics", '"analytics"']], group)}</div>
        <p class="small-label">orders · ${c.partitions} partitions · ${c.orders.length} orders</p>
        ${logs.map((l, p) => lane(`P${p}`, l.map((m) => cell(m.o.slice(-2), "keyed", `--c:${keyColor(c.orders.indexOf(m.o))}`, m.o)).join(""))).join("")}
        <div class="groups">${Object.entries(groups)
          .map(([g, ids]) => `<div class="group"><p class="small-label">group.id "${g}"</p>${ids.map((id) => `<div class="consumer ${owned[id].length ? "fine" : "idle"}"><b class="num">${id}</b><span>${owned[id].length ? owned[id].map((p) => `P${p}`).join(" ") : "idle"}</span></div>`).join("")}</div>`)
          .join("")}</div>
        <div class="boards" style="--n:2"><div class="board${fraud === 12 ? " matched" : ""}"><div class="lab">Fraud sees</div><div class="val num">${fraud}<small>/12</small></div></div><div class="board${analytics === 12 ? " matched" : ""}"><div class="lab">Analytics sees</div><div class="val num">${analytics}<small>/12</small></div></div></div>`;
      solved(fraud === 12 && analytics === 12);
    };
    bind(el, { group: (v) => ((group = v), paint()) });
    paint();
  },

  // 07: where does a new consumer group start?
  reset(el, c, solved) {
    let reset = c.start;
    const paint = () => {
      const size = c.history + c.fresh;
      const from = startOffset({ committed: null, reset, size: c.history });
      const cells = Array.from({ length: size }, (_, o) => cell(o, `${o >= c.history ? "fresh" : "old"}${o >= from ? " read" : ""}${o === from ? " cursor" : ""}`, "", o >= c.history ? "arrived after launch" : "this morning")).join("");
      const count = size - from;
      el.innerHTML = `
        <div class="controls"><span class="small-label">auto.offset.reset</span>${seg("reset", [["latest", "latest (default)"], ["earliest", "earliest"]], reset)}</div>
        <p class="small-label">orders · partition 0 · dashboard-v2 has no committed offset, so it starts at offset <b class="num">${from}</b></p>
        ${lane("P0", cells)}
        <div class="legend"><span><i class="lg old"></i>This morning</span><span><i class="lg fresh"></i>After launch</span><span><i class="lg read"></i>Read by dashboard-v2</span></div>
        <div class="boards" style="--n:1"><div class="board${count === size ? " matched" : ""}"><div class="lab">Dashboard shows</div><div class="val num">${count}<small> orders</small></div></div></div>`;
      solved(count === size);
    };
    bind(el, { reset: (v) => ((reset = v), paint()) });
    paint();
  },

  // 08: commit timing and idempotency through a crash.
  payments(el, c, solved) {
    const s = { ...c.start };
    const paint = () => {
      const r = runPayments({ n: c.n, batch: c.batch, crashAt: c.crashAt, ...s });
      const steps = r.log
        .map((x) =>
          x.t === "charge" ? `<span class="step charge" title="charge order ${x.id}">💳 ${x.id}</span>`
          : x.t === "skip" ? `<span class="step skip" title="already charged">skip ${x.id}</span>`
          : x.t === "commit" ? `<span class="step commit" title="commit offset ${x.at}">commit ${x.at}</span>`
          : x.t === "crash" ? `<span class="step crash">💥 crash</span>`
          : `<span class="step restart">restart at ${x.from}</span>`,
        )
        .join("");
      const orders = Object.entries(r.charged).map(([id, n]) => `<div class="charge-card ${n === 1 ? "one" : n === 0 ? "zero" : "two"}"><span class="num">#${id}</span><b class="num">×${n}</b></div>`).join("");
      el.innerHTML = `
        <div class="controls">
          <span class="small-label">Commit</span>${seg("commit", [["before", "before processing"], ["after", "after processing"]], s.commit)}
          <button class="toggle" data-act="idem" aria-pressed="${s.idempotent}"><span>Idempotent charge (skip IDs already charged)</span><span class="k">${s.idempotent ? "ON" : "OFF"}</span></button>
        </div>
        <p class="small-label">What the consumer did</p>
        <div class="steps">${steps}</div>
        <p class="small-label pad">Times each order was charged</p>
        <div class="charges">${orders}</div>
        ${status([[r.lost.length === 0, r.lost.length ? `Never charged: ${r.lost.map((x) => "#" + x).join(", ")}` : "No order was lost"], [r.twice.length === 0, r.twice.length ? `Charged twice: ${r.twice.map((x) => "#" + x).join(", ")}` : "No order was charged twice"]])}`;
      solved(!r.lost.length && !r.twice.length);
    };
    bind(el, {
      commit: (v) => ((s.commit = v), paint()),
      idem: () => ((s.idempotent = !s.idempotent), paint()),
    });
    paint();
  },
};

let groupsTimer;

onChange(() => {
  if (location.hash === "#incidents") renderIncidents();
});

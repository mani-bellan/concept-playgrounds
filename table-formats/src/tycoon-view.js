// Lake tycoon's screen: pick a format and write mode, then run the week one day at a time,
// choosing tonight's compaction and cleanup. Best results per setup are kept in localStorage.
import { newGame, runDay, summary, DAYS, COMPACT, BUDGET, SLA, AUDIT, PRICE } from "./tycoon.js";
import { NAMES } from "./formats.js";
import { award } from "./progress.js";
import { esc, seg, tick } from "./ui.js";

const KEY = "tx-tycoon";
const RETAIN = {
  delta: "VACUUM keeps files for delta.deletedFileRetentionDuration, 7 days by default",
  iceberg: "expire_snapshots only expires snapshots older than history.expire.max-snapshot-age-ms, 5 days by default",
  hudi: "the cleaner keeps the file slices of the last hoodie.clean.commits.retained commits, 10 by default",
};
const MODE = { cow: "Copy-on-write", mor: "Merge-on-read" };
const usd = (n) => `$${Math.round(n).toLocaleString("en-US")}`;
const gb = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)} TB` : `${Math.round(n)} GB`);

function best() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

export function renderTycoon() {
  const el = document.querySelector("#view-tycoon");
  if (el.dataset.ready) return;
  el.dataset.ready = "1";
  const s = { format: "hudi", mode: "cow", policy: { compact: "off", cleanup: false }, g: null };
  let prevBill = 0;

  const intro = `<div class="page-head">
      <p class="kicker">Lake tycoon · a game</p>
      <h1 class="h1-sm">Run the orders table for a week. <span class="hi">Don't blow the budget.</span></h1>
      <p class="lede">QuickBite's 500 GB orders table takes a CDC feed of updates all day while dashboards query it. Pick a format and write mode, then run the week one day at a time and decide what runs each night. Hit all three targets: a bill under <b>${usd(BUDGET)}</b>, dashboard queries under <b>${SLA} s</b>, and Friday's audit passed.</p>
    </div>`;

  function setup() {
    const b = best();
    const bestOf = (f, m) => (b[`${f}-${m}`] ? `<span class="stars small">${"★".repeat(b[`${f}-${m}`].score)}${"☆".repeat(3 - b[`${f}-${m}`].score)}</span>` : "");
    return `${intro}
      <section class="scene">
        <div class="scene-head"><span class="tag">Monday morning</span><h2>Set up the table</h2></div>
        <div class="controls wrap">
          <div><span class="small-label">Format</span>${seg("tyfmt", [["delta", "Delta Lake"], ["iceberg", "Iceberg"], ["hudi", "Hudi"]], s.format)}</div>
          <div><span class="small-label">Write mode</span>${seg("tymode", [["cow", "Copy-on-write"], ["mor", "Merge-on-read"]], s.mode)}</div>
        </div>
        <p class="hint-text">Each CDC batch updates 4 orders spread over 4 daily partitions of 125 GB files. Made-up prices with real ratios: <span class="num">${usd(PRICE.writeGB * 1000)}</span> of compute per TB written, <span class="num">$${PRICE.queryFile}</span> per file a query opens, <span class="num">$${PRICE.storageGBday}</span> per GB of storage per day.</p>
        <ol class="week">${DAYS.map((d, i) => `<li class="day"><b>${d.name}</b><span>${d.event}</span>${i === AUDIT.day ? '<i class="day-flag">audit</i>' : ""}</li>`).join("")}</ol>
        <button class="btn" data-act="start">Start the week</button>
        <p class="small-label pad">Your best weeks: ${["delta", "iceberg", "hudi"].flatMap((f) => ["cow", "mor"].map((m) => (bestOf(f, m) ? `${NAMES[f].replace("Apache ", "")} ${m === "cow" ? "CoW" : "MoR"} ${bestOf(f, m)}` : ""))).filter(Boolean).join(" · ") || "none yet"}</p>
      </section>`;
  }

  function dayCard(d, i) {
    const r = s.g.ledger[i];
    const now = i === s.g.day;
    const cls = r ? (r.slaOk && r.audit?.ok !== false ? "done ok" : "done bad") : now ? "now" : "";
    const facts = r ? `<span class="num">${usd(r.cost.total)}</span><span class="num">${r.latency.toFixed(1)} s</span>${r.audit ? `<span>${r.audit.ok ? "audit ✓" : "audit ✗"}</span>` : ""}` : `<span>${d.batches} batches</span><span>${d.queries} queries</span>`;
    return `<li class="day ${cls}"${now ? ' aria-current="step"' : ""}><b>${d.name}</b>${facts}${i === AUDIT.day && !r ? '<i class="day-flag">audit</i>' : ""}</li>`;
  }

  function boards() {
    const L = s.g.ledger;
    const bill = L.reduce((n, r) => n + r.cost.total, 0);
    const last = L.at(-1);
    const audit = L.find((r) => r.audit)?.audit;
    const pct = Math.min(100, (bill / BUDGET) * 100);
    return `<div class="boards" style="--n:4">
      <div class="board${bill > BUDGET ? " you" : ""}"><div class="lab">Bill so far</div><div class="val num" data-k="bill">${usd(bill)}</div><div class="bill-bar"><i style="width:${pct}%"></i></div><div class="sub">budget ${usd(BUDGET)}</div></div>
      <div class="board${last && !last.slaOk ? " you" : ""}"><div class="lab">Dashboard query</div><div class="val num">${last ? `${last.latency.toFixed(1)} s` : "–"}</div><div class="sub">${last ? `opens ${last.filesOpened.toFixed(1)} files on average` : `target under ${SLA} s`}</div></div>
      <div class="board"><div class="lab">Storage</div><div class="val num">${last ? gb(last.storageGB) : "500 GB"}</div><div class="sub">every data file on disk</div></div>
      <div class="board${audit && !audit.ok ? " you" : audit?.ok ? " you ok" : ""}"><div class="lab">Friday's audit</div><div class="val num">${audit ? (audit.ok ? "passed" : "failed") : "–"}</div><div class="sub">Tuesday's table, by time travel</div></div>
    </div>`;
  }

  function ledger() {
    if (!s.g.ledger.length) return "";
    const notes = (r) =>
      [r.compactions ? `compacted ${r.compactions}×` : "", r.cleaned ? `cleanup deleted ${r.cleaned} files` : "", !r.slaOk ? "dashboards too slow" : "", r.audit ? (r.audit.ok ? "audit passed" : "audit failed") : ""].filter(Boolean).join(" · ");
    return `<div class="vt-wrap ty-wrap"><table class="vt ty-ledger"><thead><tr><th>Day</th><th>Written</th><th>Files rewritten</th><th>Query</th><th>Storage</th><th>Write</th><th>Read</th><th>Store</th><th>Total</th><th>What happened</th></tr></thead><tbody>${s.g.ledger
      .map((r) => `<tr><th>${r.name}</th><td class="num">${gb(r.writtenGB)}</td><td class="num">${r.rewritten}</td><td class="num${r.slaOk ? "" : " bad"}">${r.latency.toFixed(1)} s</td><td class="num">${gb(r.storageGB)}</td><td class="num">${usd(r.cost.write)}</td><td class="num">${usd(r.cost.read)}</td><td class="num">${usd(r.cost.storage)}</td><td class="num"><b>${usd(r.cost.total)}</b></td><td>${notes(r)}</td></tr>`)
      .join("")}</tbody></table></div>`;
  }

  function tonight() {
    const d = DAYS[s.g.day];
    const auditAhead = s.g.day < AUDIT.day;
    return `<div class="ty-plan">
      <p class="small-label">Today · ${d.name}</p>
      <p class="ty-event">${d.event}</p>
      <div class="controls wrap">
        <div><span class="small-label">Compaction</span>${seg("tycompact", COMPACT, s.policy.compact)}</div>
        <label class="ty-check"><input type="checkbox" data-act="cleanup"${s.policy.cleanup ? " checked" : ""}> Clean up old files tonight</label>
      </div>
      <p class="hint-text small">Compaction merges change files back into full files (Delta OPTIMIZE, Iceberg rewrite_data_files, Hudi compaction). Cleanup deletes files no current version needs (VACUUM, expire_snapshots, the Hudi cleaner)${auditAhead ? ", and with them every older version's data" : ""}.</p>
      <div class="cta">
        <button class="btn" data-act="day">Run ${d.name}</button>
        <button class="btn ghost" data-act="rest">Run to Sunday with this plan</button>
      </div>
    </div>`;
  }

  function lessons(sum) {
    const L = s.g.ledger;
    const out = [];
    const written = L.reduce((n, r) => n + r.writtenGB, 0);
    if (!sum.stars[0])
      out.push(s.g.mode === "cow" ? `<b>Over budget.</b> Copy-on-write wrote ${gb(written)} this week to change a few orders per batch: every batch rewrote whole 125 GB files. A CDC-heavy table is what merge-on-read is for.` : `<b>Over budget.</b> Look at the ledger for the expensive column: slow reads cost money too, and so does storage you never clean.`);
    if (!sum.stars[1]) {
      const worst = L.reduce((a, b) => (b.latency > a.latency ? b : a));
      out.push(`<b>Dashboards were too slow on ${sum.breaches} day${sum.breaches > 1 ? "s" : ""}</b>, worst on ${worst.name} at ${worst.latency.toFixed(1)} s, when a query opened ${worst.filesOpened.toFixed(0)} files on average. Merge-on-read needs compaction, and a flash sale needs it more often than nightly.`);
    }
    if (!sum.stars[2])
      out.push(`<b>The audit failed.</b> Cleanup ran after Tuesday and before Friday, so it deleted files Tuesday's version needed, and time travel answered: <code class="num">${esc(sum.audit.error)}</code> Real tables keep history for a retention window: ${RETAIN[s.g.format]}. Keep it longer than anyone will look back.`);
    if (!out.length) out.push("A clean week: under budget, fast dashboards, and the auditor got Tuesday's table. Try another format, or beat your bill.");
    return out.map((x) => `<li>${x}</li>`).join("");
  }

  function finale() {
    const sum = summary(s.g);
    const key = `${s.g.format}-${s.g.mode}`;
    const b = best();
    if (!b[key] || sum.score > b[key].score || (sum.score === b[key].score && sum.total < b[key].total)) localStorage.setItem(KEY, JSON.stringify({ ...b, [key]: { score: sum.score, total: Math.round(sum.total) } }));
    if (sum.score === 3) award("tycoon");
    const star = (ok, label) => `<li class="${ok ? "ok" : ""}"><span class="stars">${ok ? "★" : "☆"}</span>${label}</li>`;
    return `<section class="scene ty-end">
      <div class="scene-head"><span class="tag">Sunday night</span><h2>${["Rough week.", "One out of three.", "Close.", "Three stars."][sum.score]} ${NAMES[s.g.format]}, ${MODE[s.g.mode].toLowerCase()}, ${usd(sum.total)}.</h2></div>
      <ul class="ty-stars">${star(sum.stars[0], `Bill under ${usd(BUDGET)}`)}${star(sum.stars[1], `Dashboards under ${SLA} s every day`)}${star(sum.stars[2], "Friday's audit passed")}</ul>
      <ul class="ty-lessons">${lessons(sum)}</ul>
      <div class="cta"><button class="btn" data-act="again">Play another week</button><a class="btn ghost" href="#sandbox/compare">See copy-on-write vs merge-on-read</a></div>
    </section>`;
  }

  function paint() {
    if (!s.g) return void (el.innerHTML = setup());
    const done = s.g.day >= DAYS.length;
    el.innerHTML = `${intro}
      <section class="scene">
        <div class="scene-head"><span class="tag">${NAMES[s.g.format]} · ${MODE[s.g.mode]}</span><h2>${done ? "The week is over" : `Day ${s.g.day + 1} of 7`}</h2></div>
        <ol class="week">${DAYS.map(dayCard).join("")}</ol>
        ${boards()}
        ${done ? "" : tonight()}
        ${ledger()}
      </section>
      ${done ? finale() : ""}`;
    const bill = s.g.ledger.reduce((n, r) => n + r.cost.total, 0);
    tick(el.querySelector('[data-k="bill"]'), prevBill, bill, usd);
    prevBill = bill;
  }

  el.addEventListener("click", (e) => {
    const b = e.target.closest("button,input");
    if (!b) return;
    if (b.dataset.seg === "tyfmt") s.format = b.dataset.v;
    else if (b.dataset.seg === "tymode") s.mode = b.dataset.v;
    else if (b.dataset.seg === "tycompact") s.policy.compact = b.dataset.v;
    else if (b.dataset.act === "cleanup") return void (s.policy.cleanup = b.checked);
    else if (b.dataset.act === "start") {
      s.g = newGame(s.format, s.mode);
      s.policy = { compact: "off", cleanup: false };
      prevBill = 0;
    } else if (b.dataset.act === "day") runDay(s.g, s.policy);
    else if (b.dataset.act === "rest") while (s.g.day < DAYS.length) runDay(s.g, s.policy);
    else if (b.dataset.act === "again") s.g = null;
    else return;
    paint();
    if (b.dataset.act === "start" || b.dataset.act === "again") window.scrollTo({ top: 0, behavior: "instant" });
  });
  paint();
}

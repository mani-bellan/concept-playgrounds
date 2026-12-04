// The Incidents tab: a list, and one incident at a time (make your call, then fix it in the simulator).
import { incidents } from "./data.js";
import { chapters } from "./chapters.js";
import { createTable, SEED_ROWS } from "./formats.js";
import { createLane, runBatch, fmtMB } from "./compare.js";
import { progress, closeIncident, onChange } from "./progress.js";
import { guessBlock, seg, esc } from "./ui.js";
import { mid } from "./playground.js";

const $ = (sel) => document.querySelector(sel);
const root = () => $("#view-incidents");

export function renderIncidents() {
  const done = Object.keys(progress.incidents).length;
  root().innerHTML = `
    <div class="page-head">
      <p class="kicker">Incidents</p>
      <h1 class="h1-sm">Eight things that break in a lakehouse. <span class="hi">You're on call.</span></h1>
      <p class="lede">Make your call, then fix it in the simulator. Every incident is something data teams really hit with Delta, Iceberg, or Hudi. ${done} of ${incidents.length} resolved.</p>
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
  const next = incidents[incidents.indexOf(c) + 1];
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
      <details class="sql"><summary>Show the fix in code</summary><pre>${esc(c.code)}</pre></details>
    </section>
    <div class="case-nav">
      <a class="btn ghost" href="#course/${c.chapter}">← Chapter ${c.chapter}</a>
      ${next ? `<a class="btn" href="#incidents/${next.id}">Incident ${next.id} →</a>` : '<a class="btn" href="#labs">Build real tables →</a>'}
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
  } else if (state.solved) v.innerHTML = `<span class="hint-text">Fixed. Now make your call above to close the incident.</span>`;
  else v.innerHTML = state.guessed ? `<span class="hint-text">Now fix it in the simulator.</span>` : "";
}

/* Shared pieces */
const status = (items) => `<ul class="checks">${items.map(([ok, text]) => `<li class="${ok ? "ok" : "no"}">${ok ? "✓" : "✗"} ${text}</li>`).join("")}</ul>`;
const chip = (text, cls = "", title = "") => `<span class="q-file ${cls}"${title ? ` title="${esc(title)}"` : ""}>${esc(text)}</span>`;
function bind(el, handlers) {
  el.onclick = (e) => {
    const b = e.target.closest("[data-seg],[data-act]");
    if (!b || b.disabled) return;
    const h = handlers[b.dataset.seg || b.dataset.act];
    if (h) h(b.dataset.v ?? b.dataset.arg, b);
  };
}

/* The models behind the simulators that don't run the full engine. Exported for the tests. */

// 01: what a reader counts while a nightly overwrite is half done.
export function readerCount({ storage, wrote, files, rowsPerFile }) {
  const finished = wrote >= files;
  if (storage === "table") return files * rowsPerFile; // the last commit names exactly one full version
  return finished ? files * rowsPerFile : (files + wrote) * rowsPerFile; // a folder listing sees old + new
}

// 03: which version files survive VACUUM with a retention, given the day each version was written.
export function vacuumKeeps({ versionDays, today, retentionDays }) {
  const last = versionDays.length - 1;
  // Version k's file is removed by version k+1; VACUUM deletes it once that is older than the retention.
  return versionDays.map((_, k) => k === last || today - versionDays[k + 1] <= retentionDays);
}

// 04: does B's commit conflict with A's? Only if A changed a partition B read.
export function conflicts({ aChanged, bReads }) {
  return bReads === "all" || bReads.some((p) => aChanged.includes(p));
}

// 06: what each way of renaming amount to total reads back.
export function renameResult(approach, rows) {
  if (approach === "delta") return { error: "[DELTA_UNSUPPORTED_RENAME_COLUMN] Renaming a column needs column mapping. Enable it with delta.columnMapping.mode = 'name'." };
  const byName = approach === "hive";
  return {
    rows: rows.map((r) => ({ id: r.id, total: byName && r.file === "old" ? null : r.amount })),
    warning: approach === "deltaMapping" ? "Turning on column mapping upgraded the table protocol (minReaderVersion 2, minWriterVersion 5). Readers that don't support column mapping can no longer read this table." : null,
  };
}

// 07: a merge-on-read table taking one batch an hour, compacted every n deltacommits (0 = never).
export function compactionRun(hours, every) {
  const t = createLane("hudi", "mor", { compactEvery: 0 }); // only the compactions we run below
  let behind = 0;
  for (let i = 0; i < hours; i++) {
    runBatch(t, i);
    behind++;
    if (every && (i + 1) % every === 0) {
      t.apply({ type: "compact" });
      behind = 0;
    }
  }
  return { t, reader: t.stats().readerFiles, written: t.totals.dataBytesWritten - 100 * 5e6, behind };
}

// 08: a day of work for a table, measured on the simulator.
export function dayCost(table, type) {
  const t = createLane("hudi", type);
  let bytes = 0;
  let opens = 0;
  const sample = 5;
  for (let i = 0; i < sample; i++) {
    bytes += runBatch(t, i).dataBytes; // merge-on-read compacts itself every 5 deltacommits, as Spark writers do
    opens += t.stats().readerFiles;
  }
  return { written: (bytes / sample) * table.writes, opened: Math.round((opens / sample) * table.reads) };
}

const SIMS = {
  atomic(el, c, solved) {
    let storage = "folder";
    let wrote = c.crashAfter;
    const paint = () => {
      const n = readerCount({ storage, wrote, files: c.files, rowsPerFile: c.rowsPerFile });
      const want = c.files * c.rowsPerFile;
      const finished = wrote >= c.files;
      const old = Array.from({ length: c.files }, (_, i) => chip(`part-0000${i}-old.parquet`, storage === "folder" && finished ? "skip gone" : storage === "table" && finished ? "skip" : "open", "last night's file"));
      const fresh = Array.from({ length: wrote }, (_, i) => chip(`part-0000${i}-new.parquet`, storage === "table" && !finished ? "skip" : "open fresh", storage === "table" && !finished ? "written, but no commit names it" : "new file"));
      el.innerHTML = `
        <div class="controls wrap">
          <div><span class="small-label">Storage</span>${seg("storage", [["folder", "Plain Parquet folder"], ["table", "Table format (Delta, Iceberg, or Hudi)"]], storage)}</div>
          <div class="slider"><label class="small-label" for="wrote">Job crashes after writing</label><input type="range" id="wrote" min="0" max="${c.files}" value="${wrote}"/><b class="num">${finished ? "all 4 (finished)" : `${wrote} of ${c.files}`}</b></div>
        </div>
        <p class="small-label">What the 06:00 reader opens${storage === "table" ? ` · ${finished ? "commit 2 names the new files" : "the last commit still names last night's files"}` : " · everything in the folder"}</p>
        <div class="q-files">${old.join("")}${fresh.join("")}${storage === "table" ? chip(finished ? "_delta_log/…0002.json" : "_delta_log/…0001.json", "open meta") : ""}</div>
        <div class="boards" style="--n:1"><div class="board${n === want ? " matched" : ""}"><div class="lab">Orders the dashboard counts</div><div class="val num">${n}<small> / ${want}</small></div></div></div>
        ${status([[n === want, n === want ? "Every order counted once" : `${n - want} orders counted twice`]])}`;
      el.querySelector("#wrote").oninput = (e) => {
        wrote = Number(e.target.value);
        paint();
      };
      solved(storage === "table");
    };
    bind(el, { storage: (v) => ((storage = v), paint()) });
    paint();
  },

  smallfiles(el, c, solved) {
    const today = "2026-12-04";
    const t = createTable("delta", "cow", { seed: SEED_ROWS.concat([{ order_id: "o-1007", customer: "ana", amount: 120, status: "placed", order_date: "2026-12-03" }]) });
    let id = 1100;
    const batch = (n) => {
      for (let i = 0; i < n; i++) t.apply({ type: "insert", rows: [{ order_id: `o-${id++}`, customer: "mei", amount: 50 + (id % 90), status: "placed", order_date: today }] });
    };
    batch(c.batches);
    let msg = "";
    const paint = () => {
      const live = [...t.snapshot().values()].filter((a) => a.partitionValues.order_date === today);
      const onDisk = [...t.disk.values()].filter((f) => f.kind === "data" && f.part === today).length;
      el.innerHTML = `
        <div class="controls">
          <button class="btn small ghost" data-act="more">4 more micro-batches</button>
          <button class="btn small" data-act="optimize">OPTIMIZE</button>
          <button class="btn small ghost" data-act="vacuum">VACUUM</button>
        </div>
        ${msg ? `<p class="hint-text small">${msg}</p>` : ""}
        <p class="small-label">order_date=${today}/ · files in the current version (${live.length})</p>
        <div class="q-files">${live.map((a) => chip(mid(a.path.split("/").pop(), 30), "open", `${a.path} · ${JSON.parse(a.stats).numRecords} row`)).join("")}</div>
        <div class="boards" style="--n:2"><div class="board${live.length <= 1 ? " matched" : ""}"><div class="lab">Files a query on today opens</div><div class="val num">${live.length}</div></div><div class="board"><div class="lab">Data files on disk for today</div><div class="val num">${onDisk}</div></div></div>
        ${status([[live.length <= 1, live.length <= 1 ? "One file for today's partition" : `${live.length} tiny files for today's partition`]])}`;
      solved(live.length <= 1);
    };
    bind(el, {
      more: () => ((msg = "Four more commits, four more tiny files."), batch(4), paint()),
      optimize: () => ((msg = t.apply({ type: "compact" }).note), paint()),
      vacuum: () => ((msg = "VACUUM deletes files no version needs. It doesn't merge anything: every tiny file is still part of the table."), t.apply({ type: "cleanup" }), paint()),
    });
    paint();
  },

  vacuum(el, c, solved) {
    let retention = 7;
    let ran = false;
    const paint = () => {
      const keeps = vacuumKeeps({ versionDays: c.versionDays, today: c.today, retentionDays: retention });
      const shown = ran ? keeps : keeps.map(() => true);
      const ok = shown[c.need];
      el.innerHTML = `
        <div class="controls wrap">
          <div><span class="small-label">delta.deletedFileRetentionDuration</span>${seg("ret", [[0, "0 hours"], [7, "7 days (default)"], [30, "30 days"]], retention)}</div>
          <button class="btn small" data-act="run">Run VACUUM, then read version ${c.need}</button>
        </div>
        <p class="small-label">Versions and their data files · today is day ${c.today}</p>
        <div class="vac">${c.versionDays.map((d, k) => `<div class="vac-v${k === c.need ? " need" : ""}${shown[k] ? "" : " gone"}"><b class="num">v${k}</b><span class="num">day ${d} · ${c.today - d} days ago</span><span class="vac-file">${shown[k] ? (k === c.versionDays.length - 1 ? "current file" : `file kept`) : "file deleted"}</span></div>`).join("")}</div>
        ${ran ? status([[ok, ok ? `Version ${c.need} reads fine (${c.today - c.versionDays[c.need]} days old)` : `Version ${c.need}: FILE_NOT_EXIST. Its file was replaced ${c.today - c.versionDays[c.need + 1]} days ago, beyond the ${retention}-day retention`]]) : `<p class="hint-text small">Pick a retention, then run VACUUM. Each version replaced the previous version's file.</p>`}`;
      solved(ran && ok);
    };
    bind(el, {
      ret: (v) => ((retention = Number(v)), (ran = false), paint()),
      run: () => ((ran = true), paint()),
    });
    paint();
  },

  conflict(el, c, solved) {
    let cond = "id";
    const paint = () => {
      const bReads = cond === "id" ? "all" : cond === "part" ? ["2026-12-02"] : ["2026-12-01", "2026-12-02"];
      const clash = conflicts({ aChanged: ["2026-12-01"], bReads });
      const step = (who, text, cls = "") => `<li class="${cls}"><b>${who}</b> ${text}</li>`;
      el.innerHTML = `
        <div class="controls wrap"><div><span class="small-label">Job B's MERGE condition</span>${seg("cond", [["id", "ON t.order_id = s.order_id"], ["part", "… AND t.order_date = '2026-12-02'"], ["both", "B also fixes Dec 1"]], cond)}</div></div>
        <ol class="race">
          ${step("A", "reads version 7, rewrites a Dec 1 file, creates <code>00…08.json</code>.", "ok")}
          ${step("B", "reads version 7, writes its new files, tries to create <code>00…08.json</code>: it already exists.")}
          ${step("B", `checks what version 8 changed: files in <code>order_date=2026-12-01</code>. B read ${bReads === "all" ? "<b>every partition</b> (its condition doesn't say which)" : bReads.map((p) => `<code>${p}</code>`).join(" and ")}.`)}
          ${clash ? step("B", "fails: <code>ConcurrentAppendException: Files were added to partition [order_date=2026-12-01] by a concurrent update.</code>", "no") : step("B", "sees no overlap and commits as <code>00…09.json</code>. Nobody waited for a lock.", "ok")}
        </ol>
        ${status([[!clash, clash ? (cond === "both" ? "A real conflict: both jobs change Dec 1. Run them one after the other." : "B fails, though it never touched Dec 1") : "Both jobs committed"]])}`;
      solved(!clash);
    };
    bind(el, { cond: (v) => ((cond = v), paint()) });
    paint();
  },

  evolve(el, c, solved) {
    let pick = null;
    const paint = () => {
      const t = createTable("iceberg", "cow");
      const before = t.rows().length;
      let rewritten = 0;
      let history = true;
      if (pick === "alter") t.apply({ type: "repartition" });
      if (pick === "copy") {
        rewritten = before;
        history = false;
      }
      if (pick) t.apply({ type: "insert", rows: [{ order_id: "o-1007", customer: "ana", amount: 120, status: "placed", order_date: "2026-12-03" }] });
      const data = t.listing().filter((f) => f.kind === "data" && f.status === "live");
      el.innerHTML = `
        <div class="controls wrap"><div><span class="small-label">Plan</span>${seg("plan", [["copy", "Copy into a new monthly table"], ["alter", "ALTER TABLE … REPLACE PARTITION FIELD"]], pick)}</div></div>
        ${pick ? `<p class="small-label">Data files after the change and one new order</p>
        <div class="q-files">${(pick === "copy" ? data.map((f) => ({ ...f, path: f.path.replace(/order_date=(\d{4}-\d{2})-\d{2}/, "order_date_month=$1") })) : data).map((f) => chip(f.path.replace("data/", "").replace(/\/0{5}-.*$/, "/…parquet"), f.fresh ? "open fresh" : "open")).join("")}</div>
        <div class="boards" style="--n:2"><div class="board${rewritten === 0 ? " matched" : ""}"><div class="lab">Rows rewritten</div><div class="val num">${rewritten}<small> of ${before}</small></div><div class="sub">at 3 years of data, ${rewritten ? "terabytes over a weekend" : "nothing"}</div></div><div class="board${history ? " matched" : ""}"><div class="lab">Snapshots and time travel</div><div class="val">${history ? "kept" : "start over"}</div></div></div>
        ${status([[rewritten === 0, rewritten ? "Every row copied into the new table" : "Old files keep spec 0, new ones use spec 1"], [history, history ? "Same table, same history" : "A new table has no history; every reader must switch"]])}` : `<p class="hint-text small">Pick a plan.</p>`}`;
      solved(pick === "alter");
    };
    bind(el, { plan: (v) => ((pick = v), paint()) });
    paint();
  },

  rename(el, c, solved) {
    let pick = "hive";
    const paint = () => {
      const r = renameResult(pick, c.rows);
      const ok = !r.error && r.rows.every((x) => x.total != null);
      el.innerHTML = `
        <div class="controls wrap"><div><span class="small-label">Rename amount → total with</span>${seg("how", [["hive", "Hive table over Parquet"], ["delta", "Delta"], ["deltaMapping", "Delta + column mapping"], ["iceberg", "Iceberg"]], pick)}</div></div>
        ${r.error ? `<p class="bad-text">${esc(r.error)}</p>` : `<div class="vt-wrap"><table class="vt num"><thead><tr><th>order_id</th><th>written</th><th>total</th></tr></thead><tbody>${r.rows.map((x, i) => `<tr class="${x.total == null ? "nulls" : ""}"><td>${x.id}</td><td>${c.rows[i].file === "old" ? "before the rename" : "after"}</td><td>${x.total ?? "null"}</td></tr>`).join("")}</tbody></table></div>`}
        ${r.warning ? `<p class="hint-text small">⚠ ${r.warning}</p>` : ""}
        ${status([[ok, ok ? "Every row has its total" : r.error ? "The rename was refused" : `${r.rows.filter((x) => x.total == null).length} orders lost their total`]])}`;
      solved(ok);
    };
    bind(el, { how: (v) => ((pick = v), paint()) });
    paint();
  },

  compaction(el, c, solved) {
    let pick = "off";
    const runs = Object.fromEntries(c.options.map((o) => [o.id, compactionRun(c.hours, o.every)]));
    const paint = () => {
      const r = runs[pick];
      el.innerHTML = `
        <div class="controls wrap"><div><span class="small-label">Compaction</span>${seg("cmp", c.options.map((o) => [o.id, o.label]), pick)}</div></div>
        <p class="small-label">After ${c.hours} hourly batches · 4 partitions, 4 file groups</p>
        <div class="vt-wrap"><table class="cmp-table num"><thead><tr><th>Compaction</th><th>Files a snapshot query opens</th><th>Read-optimized view behind by</th><th>Data written</th></tr></thead><tbody>${c.options.map((o) => `<tr class="${o.id === pick ? "sel" : ""}"><th>${o.label}</th><td>${runs[o.id].reader}</td><td>${runs[o.id].behind} batch${runs[o.id].behind === 1 ? "" : "es"}</td><td>${fmtMB(runs[o.id].written)}</td></tr>`).join("")}</tbody></table></div>
        ${status([[r.reader <= 4 * 6, r.reader <= 4 * 6 ? `Snapshot queries open ${r.reader} files` : `Snapshot queries open ${r.reader} files and growing`], [r.behind <= 5, r.behind <= 5 ? `Read-optimized view at most ${r.behind || "0"} batches behind` : `Read-optimized view ${r.behind} hours stale`], [r.written < runs.every1.written || pick !== "every1", pick === "every1" ? `Writes ${fmtMB(r.written)}: as much as copy-on-write` : "Writes stay small"]])}`;
      solved(pick === c.goal);
    };
    bind(el, { cmp: (v) => ((pick = v), paint()) });
    paint();
  },

  tabletype(el, c, solved) {
    const pick = { ...c.start };
    const cost = Object.fromEntries(c.tables.map((tb) => [tb.id, { cow: dayCost(tb, "cow"), mor: dayCost(tb, "mor") }]));
    const paint = () => {
      el.innerHTML = c.tables
        .map((tb) => {
          const k = cost[tb.id][pick[tb.id]];
          return `<div class="tt">
            <div class="controls wrap"><b class="num">${tb.name}</b><span class="hint-text small">${tb.writes} write${tb.writes > 1 ? "s" : ""} a day · ${tb.reads.toLocaleString("en-US")} reads a day</span>${seg(`tt-${tb.id}`, [["cow", "Copy-on-write"], ["mor", "Merge-on-read"]], pick[tb.id])}</div>
            <div class="boards" style="--n:2"><div class="board"><div class="lab">Written per day</div><div class="val num">${fmtMB(k.written)}</div><div class="sub">other type: ${fmtMB(cost[tb.id][pick[tb.id] === "cow" ? "mor" : "cow"].written)}</div></div><div class="board"><div class="lab">Files opened by readers per day</div><div class="val num">${k.opened.toLocaleString("en-US")}</div><div class="sub">other type: ${cost[tb.id][pick[tb.id] === "cow" ? "mor" : "cow"].opened.toLocaleString("en-US")}</div></div></div>
          </div>`;
        })
        .join("") + status(c.tables.map((tb) => [pick[tb.id] === c.answerKey[tb.id], `${tb.name}: ${pick[tb.id] === c.answerKey[tb.id] ? "the expensive side is the rare one" : "paying the big cost on the busy side"}`]));
      solved(c.tables.every((tb) => pick[tb.id] === c.answerKey[tb.id]));
    };
    el.onclick = (e) => {
      const b = e.target.closest("[data-seg]");
      if (!b) return;
      pick[b.dataset.seg.slice(3)] = b.dataset.v;
      paint();
    };
    paint();
  },
};

onChange(() => {
  if (location.hash === "#incidents") renderIncidents();
});

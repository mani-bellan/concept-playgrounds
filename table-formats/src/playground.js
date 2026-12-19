// The side-by-side playground: one orders table in Delta, Iceberg, and Hudi. Every action runs on all
// three, and each column shows the files on disk, what the action wrote, and what it deleted.
import { createTable, FORMATS, NAMES, SEED_ROWS } from "./formats.js";
import { explain } from "./explain.js";
import { esc, seg } from "./ui.js";

const STATUSES = ["placed", "paid", "delivered", "refunded"];
const META_DIRS = ["_delta_log", "metadata", ".hoodie"];

// Middle-truncate a long file name so both ends stay readable.
export const mid = (s, n = 40) => (s.length <= n ? s : `${s.slice(0, Math.ceil(n * 0.45))}…${s.slice(-Math.floor(n * 0.55) + 1)}`);

// A short tag for each kind of file.
export function tag(format, f) {
  const k = f.kind;
  if (k === "data" || k === "base") return ["PQ", "data"];
  if (k === "log") return ["LOG", "delta"];
  if (k === "dv") return ["DV", "delta"];
  if (k === "deletes") return ["DEL", "delta"];
  if (k === "commit" || k === "metadata" || k === "lastCheckpoint") return ["JSON", "meta"];
  if (k === "checkpoint") return ["PQ", "meta"];
  if (k === "manifest" || k === "manifestList" || k === "instant") return ["AVRO", "meta"];
  if (k === "props") return ["CFG", "meta"];
  if (k === "mdt") return ["DIR", "meta"];
  return ["·", "house"];
}

const table = (r) => `<div class="vt-wrap"><table class="vt num"><thead><tr>${r.cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${r.data.map((d) => `<tr class="${d.gone ? "gone" : ""}">${d.cells.map((c) => `<td>${esc(String(c))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;

// What's inside one file, with notes and a close button (data-act="close").
export function fileView(format, t, path) {
  const x = explain(t, path);
  return `<div class="viewer"><div class="viewer-head"><span class="fmt-dot" style="--fc:var(--f-${format})"></span><b class="num">${esc(x.title)}</b><span class="hint-text small">${esc(x.kind ?? "")}</span><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
      ${x.blocks.map((b) => `<div class="vb">${b.label ? `<p class="small-label">${esc(b.label)}</p>` : ""}${b.code ? `<pre class="code">${esc(b.code)}</pre>` : ""}${b.rows ? table(b.rows) : ""}${b.note ? `<p class="vb-note">${b.note}</p>` : ""}</div>`).join("")}</div>`;
}

const LABEL = { live: "in the table", old: "kept for time travel", meta: "metadata", oldmeta: "older metadata", house: "housekeeping" };

export function createPlayground(el, opts = {}) {
  const compact = !!opts.compact;
  const townOrder = !compact && typeof window !== "undefined" ? window.frameElement?.townOrder : undefined;
  let tableOpts;
  if (townOrder) {
    const { id, customer, amount, status, city, item, restaurant } = townOrder;
    // Put the snapshot in an existing day so an update can also rewrite neighbouring rows.
    const seed = SEED_ROWS.map((r) => ({ ...r, city: null, item: null, restaurant: null }));
    seed.push({ order_id: id, customer, amount, status, order_date: "2026-12-02", city, item, restaurant });
    tableOpts = { seed, extraCols: ["city", "item", "restaurant"] };
  }
  // steps: one per action, with the version each format is at afterwards, for the shared time-travel slider.
  // at: the step being viewed, or null for now.
  const s = { mode: opts.mode ?? "cow", house: false, selected: null, file: null, nextId: 1007, nextDay: 3, results: {}, steps: [], at: null };
  let tables;

  const reset = () => {
    tables = Object.fromEntries(FORMATS.map((f) => [f, createTable(f, s.mode, tableOpts)]));
    s.results = {};
    s.file = null;
    s.nextId = 1007;
    s.nextDay = 3;
    s.selected = townOrder?.id ?? "o-1002";
    s.steps = [{ label: "Create the table", ids: latest() }];
    s.at = null;
  };
  reset();

  const ACTIONS = {
    insert: { label: () => `Insert 2 orders for Dec ${s.nextDay}`, op: () => {
      const d = `2026-12-${String(s.nextDay++).padStart(2, "0")}`;
      return { type: "insert", rows: [0, 1].map((i) => ({ order_id: `o-${s.nextId++}`, customer: ["ana", "mei", "omar", "ravi"][(s.nextId + i) % 4], amount: 100 + ((s.nextId * 37) % 200), status: "placed", order_date: d })) };
    } },
    update: { label: () => `Update ${s.selected}${townOrder && s.selected === townOrder.id ? ` → ${nextStatus()}` : ""}`,
      op: () => ({ type: "update", id: s.selected, set: { status: nextStatus() } }), needs: "row" },
    delete: { label: () => `Delete ${s.selected}`, op: () => ({ type: "delete", id: s.selected }), needs: "row", after: () => (s.selected = rows()[0]?.order_id) },
    merge: { label: () => "MERGE a CDC batch", op: () => {
      const r = rows().find((x) => x.order_id === s.selected) ?? rows()[0];
      const d = rows().map((x) => x.order_date).sort().at(-1);
      return { type: "merge", rows: [{ ...r, amount: r.amount + 10 }, { order_id: `o-${s.nextId++}`, customer: "lena", amount: 75, status: "placed", order_date: d }] };
    }, title: "Upsert: update the selected order and insert one new order" },
    addColumn: { label: () => "Add column tip", op: () => ({ type: "addColumn", name: "tip" }), done: () => tables.delta.cols.includes("tip") },
    repartition: { label: () => "Partition by month", op: () => ({ type: "repartition" }), done: () => tables.delta.by === "month" },
    compact: { label: () => "Compact", op: () => ({ type: "compact" }), title: "Delta OPTIMIZE · Iceberg rewrite_data_files · Hudi compaction (merge-on-read) or clustering (copy-on-write)" },
    rollback: { label: () => "Roll back", op: () => ({ type: "rollback" }), title: "Delta RESTORE · Iceberg rollback_to_snapshot · Hudi rollback" },
    cleanup: { label: () => "Clean up old files", op: () => ({ type: "cleanup" }), title: "Delta VACUUM · Iceberg expire_snapshots · Hudi clean" },
  };
  const only = opts.actions ?? Object.keys(ACTIONS);

  // The version each format reads as "now": Iceberg's current snapshot (a rollback moves it back), else the newest.
  function latest() {
    return Object.fromEntries(FORMATS.map((f) => {
      const vs = tables[f].versions();
      return [f, (vs.find((v) => v.current) ?? vs.at(-1))?.id];
    }));
  }

  function rows() {
    return tables.delta.rows();
  }

  function nextStatus() {
    const r = rows().find((x) => x.order_id === s.selected);
    if (townOrder && s.selected === townOrder.id) return r.status === "Delivered" ? "Refunded" : "Delivered";
    return STATUSES[(STATUSES.indexOf(r.status) + 1) % STATUSES.length];
  }

  function run(name) {
    const a = ACTIONS[name];
    const label = a.label();
    const op = a.op();
    for (const f of FORMATS) s.results[f] = { ...tables[f].apply(op), action: label };
    s.steps.push({ label, ids: latest() });
    a.after?.();
    if (!rows().some((r) => r.order_id === s.selected)) s.selected = rows()[0]?.order_id;
    s.file = null;
    s.at = null;
    paint();
    opts.onAction?.(name, s.results, tables);
  }

  function tree(f) {
    const t = tables[f];
    const res = s.results[f];
    const files = t.listing().filter((x) => s.house || x.status !== "house");
    const ghosts = (res?.deleted ?? []).filter((p) => s.house || t.reg.get(p)?.kind !== "requested").map((p) => ({ path: p, kind: t.reg.get(p)?.kind ?? "data", status: "deleted", ghost: true }));
    const all = [...files, ...ghosts];
    if (f === "iceberg") all.unshift({ path: "catalog", kind: "catalog", status: "meta", fresh: res?.written?.some((p) => p.endsWith(".metadata.json")) });
    const dirs = new Map();
    for (const x of all) {
      const i = x.path.lastIndexOf("/", x.path.endsWith("/") ? x.path.length - 2 : undefined);
      const dir = x.path === "catalog" ? "" : i < 0 ? "" : x.path.slice(0, i);
      if (!dirs.has(dir)) dirs.set(dir, []);
      dirs.get(dir).push(x);
    }
    const rank = (d) => (d === "" ? 0 : META_DIRS.some((m) => d === m || d.startsWith(m + "/")) ? 1 : 2);
    const order = [...dirs.keys()].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
    return order
      .map((d) => {
        const items = dirs.get(d).sort((a, b) => (a.path < b.path ? -1 : 1));
        const head = d ? `<div class="ft-dir" title="${esc(d)}/">${esc(d)}/</div>` : "";
        return head + items.map((x) => fileRow(f, x, !!d)).join("");
      })
      .join("");
  }

  function fileRow(f, x, nested) {
    const t = tables[f];
    const name = x.path === "catalog" ? "catalog → shop.orders" : x.path.endsWith("/") ? x.path.split("/").slice(-2)[0] + "/" : x.path.split("/").pop();
    const [label, cls] = x.path === "catalog" ? ["PTR", "meta"] : tag(f, x);
    const sel = s.file && s.file.f === f && s.file.path === x.path;
    const st = x.ghost ? "deleted" : x.status;
    const why = x.ghost ? "deleted by the last action" : LABEL[st];
    return `<button class="ft-file ${st}${x.fresh ? " fresh" : ""}${nested ? " nested" : ""}${sel ? " sel" : ""}" data-file="${esc(x.path)}" data-f="${f}" title="${esc(x.path)} · ${why}"${x.ghost ? " disabled" : ""}><span class="ft-tag ${cls}">${label}</span><span class="ft-name num">${esc(mid(name, compact ? 34 : 40))}</span>${x.fresh ? '<span class="ft-new">new</span>' : ""}</button>`;
  }

  function column(f) {
    const t = tables[f];
    const res = s.results[f];
    const st = t.stats();
    const wrote = res?.ok ? res.written.filter((p) => s.house || t.status(t.reg.get(p)) !== "house") : [];
    const sum = res ? (res.ok ? (res.noop ? "Nothing written" : `+${wrote.length} file${wrote.length === 1 ? "" : "s"}${res.deleted.length ? ` · −${res.deleted.length} deleted` : ""}`) : "Failed") : `Fresh table: ${t.rows().length} orders`;
    const current = townOrder && s.at === null && t.rows().find((r) => r.order_id === townOrder.id);
    return `<section class="fmt" style="--fc:var(--f-${f})">
      <header class="fmt-head"><span class="fmt-dot"></span><b>${NAMES[f]}</b><span class="fmt-sum num${res && !res.ok ? " bad" : ""}">${sum}</span></header>
      ${townOrder && s.at === null ? `<p class="fmt-note num"><b>${esc(townOrder.id)}</b> · ${current ? `${esc(current.status)} · ₹${current.amount}` : "Not in table"}</p>` : ""}
      ${res ? `<p class="fmt-note${res.ok ? "" : " bad"}">${res.ok ? res.note : esc(res.error)}</p>` : `<p class="fmt-note">${INTRO[f]}</p>`}
      ${s.at === null ? `<div class="ft" role="list">${tree(f)}</div>` : asOf(f)}
      ${compact ? "" : `<div class="fmt-foot"><span><b class="num">${st.filesOnDisk}</b> files on disk</span><span><b class="num">${st.readerFiles}</b> data files a full read opens</span></div>`}
    </section>`;
  }

  // What one format returns when you time travel to the step on the slider.
  function asOf(f) {
    const t = tables[f];
    const step = s.steps[s.at];
    const id = step.ids[f];
    const v = t.versions().find((x) => x.id === id);
    const noun = { delta: "version", iceberg: "snapshot", hudi: "instant" }[f];
    const same = s.at > 0 && s.steps[s.at - 1].ids[f] === id ? `<p class="hint-text small">No new ${noun} at this step: the action wrote nothing.</p>` : "";
    if (!v) return `<div class="asof"><p class="asof-head"><span class="ft-tag meta">AS OF</span><b class="num">${esc(String(id))}</b></p><p class="bad-text">This ${noun} is gone from the timeline. ${f === "hudi" ? "A rollback deletes the instant it undoes, and changing the partition field recreated the table." : ""}</p></div>`;
    let body;
    try {
      const rs = t.read(id).map((r) => t.shape(r)).sort((a, b) => (a.order_id < b.order_id ? -1 : 1));
      body = `<ul class="asof-rows">${rs.map((r) => `<li class="num"><b>${r.order_id}</b><span>${esc(r.status)}</span><span>${r.amount}</span></li>`).join("")}</ul><p class="hint-text small">${rs.length} rows</p>`;
    } catch (e) {
      body = `<p class="bad-text">Time travel failed: ${esc(e.message)}</p>`;
    }
    return `<div class="asof"><p class="asof-head"><span class="ft-tag meta">AS OF</span><b class="num">${noun} ${esc(v.label)}</b></p>${same}${body}</div>`;
  }

  function slider() {
    const last = s.steps.length - 1;
    const pos = s.at ?? last;
    const step = s.steps[pos];
    return `<div class="scrub" role="group" aria-label="Time travel">
      <span class="small-label">Time travel</span>
      <div class="scrub-track">${s.steps.map((x, i) => `<button class="scrub-step${i <= pos ? " on" : ""}${i === pos ? " at" : ""}" data-step="${i}" aria-label="Step ${i}: ${esc(x.label)}" title="${i}. ${esc(x.label)}"${i === pos ? ' aria-current="step"' : ""}></button>`).join("")}</div>
      <span class="scrub-label">${s.at === null ? `Now · step ${last}: ${esc(step.label)}` : `As of step ${pos}: ${esc(step.label)} <button class="link-btn" data-act="now">Back to now</button>`}</span>
    </div>`;
  }

  function viewer() {
    if (!s.file) return `<p class="hint-text small viewer-empty">Click any file to see what's inside it.</p>`;
    return fileView(s.file.f, tables[s.file.f], s.file.path);
  }

  function paint() {
    const rs = rows();
    const btn = (name) => {
      const a = ACTIONS[name];
      const off = (a.needs === "row" && !rs.length) || a.done?.();
      return `<button class="btn small${name === "rollback" || name === "cleanup" ? " ghost" : ""}" data-run="${name}"${off ? " disabled" : ""}${a.title ? ` title="${esc(a.title)}"` : ""}>${esc(a.label())}</button>`;
    };
    el.innerHTML = `
      ${compact ? "" : `<div class="controls wrap pg-controls">
        <div><span class="small-label">Write mode</span>${seg("pgmode", [["cow", "Copy-on-write"], ["mor", "Merge-on-read"]], s.mode)}</div>
        <label class="check"><input type="checkbox" data-act="house"${s.house ? " checked" : ""}/> Show housekeeping files</label>
        <button class="link-btn" data-act="reset">Start over</button>
      </div>
      <p class="hint-text small mode-note">${s.mode === "cow" ? "Copy-on-write: changing a row rewrites the file it lives in." : "Merge-on-read: changes are written on the side (Delta deletion vectors, Iceberg delete files, Hudi log files) and merged when you read."}</p>`}
      ${townOrder ? `<p class="mode-note"><b>DataTown snapshot · ${esc(townOrder.id)}</b> · ${esc(townOrder.customer)} in ${esc(townOrder.city)} · ${esc(townOrder.item)} from ${esc(townOrder.restaurant)} · ₹${townOrder.amount} · ${esc(townOrder.status)}. Changes here only affect the three tables below.</p>` : ""}
      <div class="pg-rows"><span class="small-label">orders · ${rs.length} rows · click one to pick it</span><div class="chips">${rs.map((r) => `<button class="row-chip${r.order_id === s.selected ? " sel" : ""}" data-row="${r.order_id}" title="${esc(JSON.stringify(r)).replaceAll('"', '&quot;')}"><b class="num">${r.order_id}</b><span>${esc(r.status)} · ${r.order_date.slice(5)}</span></button>`).join("")}</div></div>
      <div class="pg-actions">${only.map(btn).join("")}</div>
      ${compact || s.steps.length < 2 ? "" : slider()}
      <div class="fmts">${FORMATS.map(column).join("")}</div>
      ${compact ? "" : `<div class="legend ft-legend"><span><i class="lg fresh"></i>Written by the last action</span><span><i class="lg live"></i>Part of the table now</span><span><i class="lg old"></i>On disk, not in the current version</span><span><i class="lg gone"></i>Deleted by the last action</span></div>`}
      <div class="viewer-slot">${viewer()}</div>`;
  }

  el.onclick = (e) => {
    const b = e.target.closest("[data-run],[data-row],[data-file],[data-step],[data-act],[data-seg]");
    if (!b || b.disabled) return;
    if (b.dataset.run) return run(b.dataset.run);
    if (b.dataset.row) return ((s.selected = b.dataset.row), paint());
    if (b.dataset.file) {
      s.file = s.file?.path === b.dataset.file && s.file.f === b.dataset.f ? null : { f: b.dataset.f, path: b.dataset.file };
      paint();
      if (s.file) el.querySelector(".viewer")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      return;
    }
    if (b.dataset.step) return goTo(Number(b.dataset.step));
    if (b.dataset.act === "now") return goTo(s.steps.length - 1);
    if (b.dataset.seg === "pgmode") return ((s.mode = b.dataset.v), reset(), paint());
    if (b.dataset.act === "reset") return (reset(), paint());
    if (b.dataset.act === "close") return ((s.file = null), paint());
  };
  // Move the slider; the last step is now. Keeps keyboard focus on the slider.
  function goTo(i) {
    const last = s.steps.length - 1;
    i = Math.max(0, Math.min(last, i));
    s.at = i === last ? null : i;
    s.file = null;
    paint();
    el.querySelector(`[data-step="${i}"]`)?.focus();
  }
  el.onkeydown = (e) => {
    const b = e.target.closest?.("[data-step]");
    if (!b || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const i = Number(b.dataset.step);
    goTo(e.key === "Home" ? 0 : e.key === "End" ? s.steps.length - 1 : i + (e.key === "ArrowRight" ? 1 : -1));
  };
  el.onchange = (e) => {
    if (e.target.dataset.act === "house") {
      s.house = e.target.checked;
      paint();
    }
  };
  paint();
  return { run, tables: () => tables, state: s };
}

const INTRO = {
  delta: "Data files in partition folders, and a _delta_log/ folder with one JSON file per commit.",
  iceberg: "Data files under data/, and a tree of metadata under metadata/, with the catalog pointing at the top.",
  hudi: "File groups in partition folders, and a .hoodie/ folder with the timeline of every action.",
};

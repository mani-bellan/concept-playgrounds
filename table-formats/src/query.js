// "Follow one query": how each format turns SELECT … WHERE order_date = … AND order_id = … into a list
// of files to open, step by step. It reads the playground's tables, so changes there show up here.
import { NAMES } from "./formats.js";
import { esc, seg } from "./ui.js";
import { mid } from "./playground.js";

const short = (p) => p.split("/").pop();

// Build the read plan for one table. Exported for the tests.
export function plan(t, q) {
  return PLANS[t.format](t, q);
}

const PLANS = {
  delta(t, q) {
    const steps = [];
    const latest = t.log.length - 1;
    const cp = t.lastCheckpoint && t.lastCheckpoint.version <= latest ? t.lastCheckpoint.version : null;
    const commits = t.log.filter((c) => (cp == null ? true : c.version > cp)).map((c) => `_delta_log/${String(c.version).padStart(20, "0")}.json`);
    steps.push({ title: "Find the latest version", text: cp == null ? `List <code>_delta_log/</code>. There's no checkpoint yet, so the reader will replay every commit from version 0 to ${latest}.` : `Read <code>_last_checkpoint</code>: the latest checkpoint is version ${cp}. Then list <code>_delta_log/</code> for commits after it, up to version ${latest}.`, open: cp == null ? [] : ["_delta_log/_last_checkpoint"] });
    steps.push({ title: "Load the log", text: cp == null ? `Read ${commits.length} JSON commit${commits.length > 1 ? "s" : ""}.` : `Read the checkpoint (the state at version ${cp}) and ${commits.length} JSON commit${commits.length === 1 ? "" : "s"} after it.`, open: [...(cp == null ? [] : [`_delta_log/${String(cp).padStart(20, "0")}.checkpoint.parquet`]), ...commits] });
    const live = [...t.snapshot().values()];
    steps.push({ title: "Replay the actions", text: `Apply add and remove in order. ${live.length} data file${live.length === 1 ? "" : "s"} make up the table now. No data file has been opened yet.`, open: [] });
    const pv = t.partCol === "order_month" ? q.date.slice(0, 7) : q.date;
    const inPart = live.filter((a) => a.partitionValues[t.partCol] === pv);
    steps.push({ title: "Skip partitions", text: `Every add action carries its partition value. Keep only <code>${t.partCol} = '${pv}'</code>: ${inPart.length} of ${live.length} files.`, open: [], skip: live.filter((a) => !inPart.includes(a)).map((a) => a.path) });
    const keep = inPart.filter((a) => {
      const s = JSON.parse(a.stats);
      return !s.minValues.order_id || (s.minValues.order_id <= q.id && q.id <= s.maxValues.order_id);
    });
    steps.push({ title: "Skip by column stats", text: `Each add also has min and max values per column. Files whose order_id range can't contain ${q.id} are skipped: ${keep.length} left.`, open: [], skip: inPart.filter((a) => !keep.includes(a)).map((a) => a.path) });
    const dvs = keep.map((a) => t.dvPositions(a.deletionVector)?.path).filter(Boolean);
    const rows = t.located().filter((x) => keep.includes(x.add) && x.row.order_id === q.id).map((x) => x.row);
    steps.push({ title: "Read the data", text: `Open ${keep.length} Parquet file${keep.length === 1 ? "" : "s"}${dvs.length ? ` and ${dvs.length} deletion vector${dvs.length > 1 ? "s" : ""}, skipping the rows they mark deleted` : ""}. ${rows.length ? `Found ${q.id}.` : `${q.id} isn't in the table.`}`, open: [...keep.map((a) => a.path), ...new Set(dvs)], rows });
    return steps;
  },

  iceberg(t, q) {
    const steps = [];
    const s = t.snap();
    steps.push({ title: "Ask the catalog", text: "The catalog returns one thing: where the current metadata.json is. Read it.", open: ["catalog", t.pointer] });
    steps.push({ title: "Pick the snapshot", text: `current-snapshot-id is …${s.id.slice(-4)}. Read its manifest list.`, open: [s.manifestList] });
    const inRange = (mp) => {
      const m = t.manifests.get(mp);
      const parts = m.entries.filter((e) => e.status !== 2).map((e) => t.reg.get(e.path).part);
      const want = t.specs[m.spec].by === "month" ? q.date.slice(0, 7) : q.date;
      return parts.some((p) => p === want);
    };
    const mans = s.manifests.filter(inRange);
    steps.push({ title: "Skip manifests", text: `The manifest list stores each manifest's partition range. ${mans.length} of ${s.manifests.length} manifests can hold ${q.date}; the rest are skipped without being opened.`, open: mans, skip: s.manifests.filter((m) => !mans.includes(m)) });
    const files = mans.flatMap((mp) => t.manifests.get(mp).entries.filter((e) => e.status !== 2).map((e) => t.reg.get(e.path)));
    const want = (f) => f.part === (t.specs[f.spec].by === "month" ? q.date.slice(0, 7) : q.date);
    const data = files.filter((f) => f.content === 0 && want(f));
    const keep = data.filter((f) => {
      const ids = f.rows.map((r) => r.order_id).sort();
      return ids[0] <= q.id && q.id <= ids.at(-1);
    });
    const dels = files.filter((f) => f.content === 1 && want(f) && f.deletes.some((d) => keep.some((k) => k.path === d.file)));
    steps.push({ title: "Skip data files", text: `Manifests list each file's partition and column bounds. ${keep.length} data file${keep.length === 1 ? "" : "s"} can hold ${q.id}${dels.length ? `, and ${dels.length} delete file${dels.length > 1 ? "s" : ""} apply to ${keep.length === 1 ? "it" : "them"}` : ""}.`, open: [], skip: files.filter((f) => !keep.includes(f) && !dels.includes(f)).map((f) => f.path) });
    const rows = t.located().filter((x) => keep.includes(x.file) && x.row.order_id === q.id).map((x) => x.row);
    steps.push({ title: "Read the data", text: `Open ${keep.length} Parquet file${keep.length === 1 ? "" : "s"}${dels.length ? ` and ${dels.length} position delete file${dels.length > 1 ? "s" : ""}` : ""}. ${rows.length ? `Found ${q.id}.` : `${q.id} isn't in the table.`}`, open: [...keep.map((f) => f.path), ...dels.map((f) => f.path)], rows });
    return steps;
  },

  hudi(t, q) {
    const steps = [];
    const latest = t.timeline.at(-1);
    steps.push({ title: "Read the timeline", text: `Read <code>hoodie.properties</code> (table type, record key, partition field) and list <code>.hoodie/timeline/</code>. The latest completed instant is ${latest.t}; anything not completed is ignored.`, open: [".hoodie/hoodie.properties"] });
    const pv = t.by === "month" ? q.date.slice(0, 7) : q.date;
    const groups = t.liveGroups(latest.t).filter((g) => g.part === pv);
    const all = t.liveGroups(latest.t);
    steps.push({ title: "List files from the metadata table", text: `Instead of listing <code>${t.partField}=${pv}/</code> in cloud storage, ask the metadata table's files index. It has ${groups.length} file group${groups.length === 1 ? "" : "s"} for this partition; the other partitions are never touched.`, open: [".hoodie/metadata/"], skip: all.filter((g) => !groups.includes(g)).flatMap((g) => t.groupRows(g, latest.t).files) });
    const slices = groups.map((g) => t.groupRows(g, latest.t));
    const logs = slices.flatMap((s) => s.files.filter((p) => t.reg.get(p).kind === "log"));
    steps.push({ title: "Build file slices", text: `For each file group take the latest base file and the log files written after it. ${t.mode === "mor" ? (logs.length ? `${logs.length} log file${logs.length > 1 ? "s" : ""} hold changes not yet compacted.` : "No log files: everything is compacted.") : "Copy-on-write has no log files: one base file per group."}`, open: [] });
    const rows = t.read().filter((r) => r.order_id === q.id);
    steps.push({ title: "Read and merge", text: `${t.mode === "mor" ? "Snapshot query: open each base file and its logs and merge them by record key, newest wins." : "Open each base file."} ${rows.length ? `Found ${q.id}.` : `${q.id} isn't in the table.`}${t.mode === "mor" && logs.length ? " A read-optimized query would open only the base files: faster, but it would miss the changes in the logs." : ""}`, open: slices.flatMap((s) => s.files), rows });
    return steps;
  },
};

export function createQuery(el, getTables) {
  const s = { format: "delta", step: 0, date: "2026-12-02", id: "o-1004" };
  const opened = (steps, upto) => steps.slice(0, upto + 1).reduce((n, x) => n + x.open.length, 0);

  function paint() {
    const tables = getTables();
    const t = tables[s.format];
    const rows = t.rows();
    if (!rows.some((r) => r.order_id === s.id)) s.id = rows.find((r) => r.order_date === s.date)?.order_id ?? rows[0]?.order_id ?? "o-1004";
    const q = { date: rows.find((r) => r.order_id === s.id)?.order_date ?? s.date, id: s.id };
    const steps = plan(t, q);
    s.step = Math.min(s.step, steps.length - 1);
    const st = steps[s.step];
    const totals = Object.fromEntries(Object.entries(tables).map(([f, tb]) => [f, plan(tb, q).reduce((n, x) => n + x.open.length, 0)]));
    el.innerHTML = `
      <div class="controls wrap">
        <div><span class="small-label">Format</span>${seg("qfmt", Object.entries(NAMES).map(([k, v]) => [k, v]), s.format)}</div>
        <div><span class="small-label">Look up</span><select class="q-pick num" aria-label="Order to look up">${rows.map((r) => `<option${r.order_id === s.id ? " selected" : ""}>${r.order_id}</option>`).join("")}</select></div>
      </div>
      <pre class="code q-sql">SELECT * FROM orders WHERE order_date = '${q.date}' AND order_id = '${q.id}'</pre>
      <ol class="jy-dots">${steps.map((x, i) => `<li class="${i < s.step ? "past" : i === s.step ? "now" : ""}"><button data-go="${i}" aria-label="Step ${i + 1}: ${esc(x.title)}">${i + 1}</button><span>${esc(x.title)}</span></li>`).join("")}</ol>
      <div class="q-step">
        <p class="jy-text">${st.text}</p>
        ${st.open.length ? `<p class="small-label">Opens</p><div class="q-files">${st.open.map((p) => `<span class="q-file open" title="${esc(p)}">${esc(p === "catalog" ? "catalog → shop.orders" : mid(short(p) || p, 44))}</span>`).join("")}</div>` : ""}
        ${st.skip?.length ? `<p class="small-label">Skips without opening</p><div class="q-files">${st.skip.map((p) => `<span class="q-file skip" title="${esc(p)}">${esc(mid(short(p), 44))}</span>`).join("")}</div>` : ""}
        ${st.rows?.length ? `<p class="small-label">Result</p><pre class="code">${esc(st.rows.map((r) => JSON.stringify(t.shape(r))).join("\n"))}</pre>` : ""}
      </div>
      <div class="jy-nav">
        <button class="btn small ghost" data-act="back"${s.step === 0 ? " disabled" : ""}>← Back</button>
        <span class="hint-text small q-count">Files opened so far: <b class="num">${opened(steps, s.step)}</b></span>
        <button class="btn small" data-act="next">${s.step === steps.length - 1 ? "Start over" : "Next →"}</button>
      </div>
      <div class="boards q-totals" style="--n:3">${Object.entries(totals).map(([f, n]) => `<div class="board${f === s.format ? " you" : ""}"><div class="lab">${NAMES[f]}</div><div class="val num">${n}<small> files</small></div><div class="sub">to answer this query</div></div>`).join("")}</div>
      <p class="hint-text small">These are the tables from the playground above. Make some changes there (try merge-on-read, a few updates, then Compact) and follow the query again.</p>`;
  }

  el.onclick = (e) => {
    const b = e.target.closest("[data-act],[data-go],[data-seg]");
    if (!b || b.disabled) return;
    if (b.dataset.seg === "qfmt") ((s.format = b.dataset.v), (s.step = 0));
    else if (b.dataset.go) s.step = Number(b.dataset.go);
    else if (b.dataset.act === "back") s.step--;
    else if (b.dataset.act === "next") s.step = s.step >= plan(getTables()[s.format], { date: s.date, id: s.id }).length - 1 ? 0 : s.step + 1;
    paint();
  };
  el.onchange = (e) => {
    if (e.target.classList.contains("q-pick")) {
      s.id = e.target.value;
      s.step = 0;
      paint();
    }
  };
  return { paint };
}

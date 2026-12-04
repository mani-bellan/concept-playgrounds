// Copy-on-write vs merge-on-read: the same batches of updates on two copies of a bigger table.
// Both run on the real simulator, scaled so each data file is about 125 MB.
import { createTable, NAMES } from "./formats.js";
import { seg, tick } from "./ui.js";

const PARTS = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
const PER = 25;
const MB = 5_000_000; // each simulated row stands for 5 MB of orders, so a 25-row file is ~125 MB
export const BATCH = 4; // rows changed per batch, like a small CDC batch
export const bigSeed = () => PARTS.flatMap((d, p) => Array.from({ length: PER }, (_, i) => ({ order_id: `o-${2000 + p * PER + i}`, customer: ["ana", "ravi", "mei", "omar", "lena"][i % 5], amount: 100 + i, status: "placed", order_date: d })));

// Rows hit by batch n: spread over the partitions, the same for everyone.
export function batchIds(n) {
  return Array.from({ length: BATCH }, (_, i) => `o-${2000 + ((n * 7 + i * 29) % (PARTS.length * PER))}`);
}

export const fmtMB = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${Math.round(b / 1e6)} MB`);

export function createLane(format, mode, opts = {}) {
  return createTable(format, mode, { seed: bigSeed(), rowBytes: MB, fileBytes: 0, ...opts });
}

export function runBatch(t, n) {
  const cur = new Map(t.rows().map((r) => [r.order_id, r]));
  return t.apply({ type: "merge", rows: batchIds(n).filter((id) => cur.has(id)).map((id) => ({ ...cur.get(id), status: "delivered", amount: cur.get(id).amount + 1 })) });
}

export function createCompare(el) {
  const s = { format: "hudi", batches: 0 };
  let lanes;
  let prev = {};
  const reset = () => {
    lanes = { cow: createLane(s.format, "cow"), mor: createLane(s.format, "mor") };
    s.batches = 0;
    s.last = {};
    prev = {};
  };
  reset();

  function numbers(mode) {
    const t = lanes[mode];
    const st = t.stats();
    return { rewritten: t.totals.rewritten, written: t.totals.dataBytesWritten - PARTS.length * PER * MB, reader: st.readerFiles, storage: st.storage, lastWrite: s.last[mode]?.dataBytes ?? 0 };
  }

  // What a full read opens, partition by partition: big blocks are full data files, slivers are small change files.
  function opens(t) {
    const files = t.scanFiles().map((p) => t.reg.get(p));
    const byPart = new Map(PARTS.map((p) => [p, []]));
    for (const f of files) {
      const part = f.part ?? (f.kind === "dv" ? t.reg.get(f.vectors[0].file).part : null);
      if (part && byPart.has(part)) byPart.get(part).push(f);
      else if (f.kind === "dv") byPart.get(PARTS[0]).push(f);
    }
    return [...byPart]
      .map(([p, fs]) => `<div class="op-row"><span class="num op-part">${p.slice(5)}</span><span class="op-files">${fs
        .sort((a, b) => b.bytes - a.bytes)
        .map((f) => `<i class="op-f ${f.bytes >= 50e6 ? "big" : "small"} ${f.kind}" title="${f.path.split("/").pop()} · ${fmtMB(f.bytes)}"></i>`)
        .join("")}</span><span class="num op-n">${fs.length}</span></div>`)
      .join("");
  }

  function lane(mode) {
    const n = numbers(mode);
    const label = mode === "cow" ? "Copy-on-write" : "Merge-on-read";
    const how = { delta: { cow: "rewrites each touched file", mor: "deletion vectors + small new files" }, iceberg: { cow: "rewrites each touched file", mor: "position delete files + small new files" }, hudi: { cow: "new base file per touched file group", mor: "log files, compacted inline every 5 deltacommits (Spark default)" } }[s.format][mode];
    return `<section class="lane-cmp ${mode}">
      <header><b>${label}</b><span class="hint-text small">${how}</span></header>
      <div class="boards" style="--n:2">
        <div class="board"><div class="lab">Files rewritten</div><div class="val num" data-k="${mode}-rewritten">${n.rewritten}</div><div class="sub">whole files copied to change a few rows</div></div>
        <div class="board"><div class="lab">Written so far</div><div class="val num" data-k="${mode}-written">${fmtMB(n.written)}</div><div class="sub">last batch: ${fmtMB(n.lastWrite)}</div></div>
        <div class="board"><div class="lab">Files a reader opens</div><div class="val num" data-k="${mode}-reader">${n.reader}</div><div class="sub">for a full scan, now</div></div>
        <div class="board"><div class="lab">Storage used</div><div class="val num" data-k="${mode}-storage">${fmtMB(n.storage)}</div><div class="sub">all data files on disk, old versions too</div></div>
      </div>
      <p class="small-label pad">What a full read opens, per partition</p>
      <div class="opens">${opens(lanes[mode])}</div>
    </section>`;
  }

  function verdict() {
    const c = numbers("cow");
    const m = numbers("mor");
    if (!s.batches) return `Start with ${PARTS.length * PER * MB / 1e9} GB in ${PARTS.length} files of 125 MB. Each batch updates ${BATCH} orders spread over the partitions, like a CDC feed.`;
    const ratio = m.written ? (c.written / m.written).toFixed(0) : "∞";
    return `After ${s.batches} batch${s.batches > 1 ? "es" : ""}: copy-on-write wrote <b>${ratio}×</b> more data, but a merge-on-read reader now opens <b>${m.reader}</b> files instead of <b>${c.reader}</b>. ${m.reader > 3 * c.reader ? "Time to compact the merge-on-read table." : ""}${s.format === "hudi" && lanes.mor.timeline.some((i) => i.requestedAs === "compaction") ? "Hudi already compacted it inline every 5 deltacommits, as Spark writers do by default: that rewrite is most of what merge-on-read wrote, and why its reader count drops back." : ""}`;
  }

  function paint() {
    el.innerHTML = `
      <div class="controls wrap">
        <div><span class="small-label">Format</span>${seg("cmpfmt", [["delta", "Delta Lake"], ["iceberg", "Iceberg"], ["hudi", "Hudi"]], s.format)}</div>
        <button class="btn small" data-act="one">Run 1 update batch</button>
        <button class="btn small ghost" data-act="ten">Run 10</button>
        <button class="btn small ghost" data-act="compact" title="Merge changes back into full data files">Compact</button>
        <button class="btn small ghost" data-act="clean" title="Delete files no current version needs">Clean up</button>
        <button class="link-btn" data-act="reset">Start over</button>
      </div>
      <p class="verdict-text" aria-live="polite">${verdict()}</p>
      <div class="cmp">${lane("cow")}${lane("mor")}</div>
      <div class="legend"><span><i class="lg big"></i>Full data file (~125 MB)</span><span><i class="lg small"></i>Small change file: ${{ delta: "deletion vector or new rows", iceberg: "delete file or new rows", hudi: "log file" }[s.format]}</span></div>`;
    for (const mode of ["cow", "mor"]) {
      const n = numbers(mode);
      for (const k of ["rewritten", "reader"]) tick(el.querySelector(`[data-k="${mode}-${k}"]`), prev[mode]?.[k] ?? n[k], n[k], (v) => String(Math.round(v)));
      prev[mode] = n;
    }
  }

  const act = (fn) => {
    for (const mode of ["cow", "mor"]) s.last[mode] = fn(lanes[mode]);
  };
  el.onclick = (e) => {
    const b = e.target.closest("[data-act],[data-seg]");
    if (!b) return;
    if (b.dataset.seg === "cmpfmt") {
      s.format = b.dataset.v;
      reset();
    } else if (b.dataset.act === "one" || b.dataset.act === "ten") {
      for (let i = 0; i < (b.dataset.act === "ten" ? 10 : 1); i++) act((t) => runBatch(t, s.batches + i));
      s.batches += b.dataset.act === "ten" ? 10 : 1;
    } else if (b.dataset.act === "compact") act((t) => t.apply({ type: "compact" }));
    else if (b.dataset.act === "clean") act((t) => t.apply({ type: "cleanup" }));
    else if (b.dataset.act === "reset") reset();
    paint();
  };
  paint();
}

export { NAMES };

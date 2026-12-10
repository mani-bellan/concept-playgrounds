// The Sandbox's write flows: one lane per format, steps joined by arrows. Play runs an arrow through
// every lane at once; the step that makes the change visible to readers is stamped. Click a file to open it.
import { flow, FLOW_OPS } from "./flows.js";
import { FORMATS, NAMES } from "./formats.js";
import { fileView, mid } from "./playground.js";
import { esc, seg, reduced } from "./ui.js";

const SUB = { delta: "commits in _delta_log/", iceberg: "a tree of metadata under a catalog pointer", hudi: "instants on the .hoodie/ timeline" };

export function createFlows(el) {
  // at: the step being played (all lanes at once), or null when every step is shown.
  const s = { op: "update", mode: "mor", at: null, sel: {}, file: null, timer: null };
  let flows;
  const load = () => (flows = Object.fromEntries(FORMATS.map((f) => [f, flow(f, s.mode, s.op)])));
  load();
  const longest = () => Math.max(...FORMATS.map((f) => flows[f].steps.length));

  const chip = (f, x, read) =>
    `<button class="fl-file${x.tag === "·" ? " house" : ""}${read ? " read" : ""}${s.file?.f === f && s.file.path === x.path ? " sel" : ""}" data-f="${f}" data-file="${esc(x.path)}" title="${esc(x.path)}"><span class="ft-tag ${read ? "" : x.cls}">${read ? "reads" : x.tag}</span><span class="num">${esc(mid(x.name, 30))}</span></button>`;
  const arrow = (cls) => `<svg class="fl-arrow ${cls}" viewBox="0 0 28 14" aria-hidden="true"><line x1="1" y1="7" x2="19" y2="7"/><path d="M18 2 L27 7 L18 12 Z"/></svg>`;

  function lane(f) {
    const L = flows[f].steps;
    const now = s.at === null ? null : Math.min(s.at, L.length - 1);
    const sel = s.sel[f] ?? (s.at === null ? L.length - 1 : now);
    const cells = L.map((st, i) => {
      const state = s.at === null || i < now ? "done" : i === now ? "now" : "todo";
      const into = i ? arrow(s.at === null || i < now ? "done" : i === now && s.at < L.length ? "flow" : "") : "";
      const files = state === "todo" ? "" : [...(st.reads ?? []).map((x) => chip(f, x, true)), ...(st.writes ?? []).map((x) => chip(f, x, false))].join("");
      return `${into}<div class="fl-step ${state}${st.commit ? " commit" : ""}${i === sel ? " sel" : ""}" data-f="${f}" data-i="${i}" role="button" tabindex="0" aria-label="Step ${i + 1}: ${esc(st.title)}"><p class="fl-title"><b class="num">${i + 1}</b>${esc(st.title)}</p>${files}${st.commit && state !== "todo" ? '<span class="fl-stamp">VISIBLE TO READERS</span>' : ""}</div>`;
    }).join("");
    const t = L[Math.min(sel, L.length - 1)];
    return `<section class="fl-lane" style="--fc:var(--f-${f})">
      <p class="fl-head"><span class="fmt-dot"></span><b>${NAMES[f]}</b><span class="hint-text small">${L.length} steps · ${SUB[f]}</span></p>
      <div class="fl-steps">${cells}</div>
      <p class="fl-say"><b>${esc(t.title)}.</b> ${esc(t.text)}</p>
    </section>`;
  }

  function paint() {
    const row = FLOW_OPS[s.op].row;
    el.innerHTML = `
      <div class="controls wrap">
        <div><span class="small-label">Operation</span>${seg("flop", Object.entries(FLOW_OPS).map(([k, v]) => [k, v.label]), s.op)}</div>
        <div><span class="small-label">Write mode</span>${seg("flmode", [["cow", "Copy-on-write"], ["mor", "Merge-on-read"]], s.mode)}</div>
        <button class="btn small" data-act="play">${s.timer ? "Pause" : s.at === null ? "▶ Play" : "▶ Resume"}</button>
        <button class="btn small ghost" data-act="next">Next step</button>
      </div>
      <p class="hint-text small">${s.op === "insert" ? `Inserting ${row}, the first order on 2026-12-03,` : `${FLOW_OPS[s.op].label === "Update" ? "Updating" : "Deleting"} ${row}`} in the 6-order table. Click a step to read it, or a file to open it.</p>
      <div class="fl">${FORMATS.map(lane).join("")}</div>
      <div class="viewer-slot">${s.file ? fileView(s.file.f, flows[s.file.f].t, s.file.path) : ""}</div>`;
  }

  const stop = () => {
    clearInterval(s.timer);
    s.timer = null;
  };
  function step() {
    s.sel = {};
    s.at = s.at === null ? 0 : s.at + 1;
    if (s.at >= longest()) {
      s.at = null;
      stop();
    }
    paint();
  }
  const restart = () => {
    stop();
    s.at = null;
    s.sel = {};
    s.file = null;
    load();
  };

  el.onclick = (e) => {
    const b = e.target.closest("[data-seg],[data-act],[data-file],.fl-step");
    if (!b) return;
    if (b.dataset.seg === "flop") (s.op = b.dataset.v), restart();
    else if (b.dataset.seg === "flmode") (s.mode = b.dataset.v), restart();
    else if (b.dataset.act === "play") {
      if (s.timer) stop();
      else {
        if (s.at === null) s.at = -1;
        step();
        if (s.at !== null) s.timer = setInterval(step, reduced ? 2400 : 1400);
      }
    } else if (b.dataset.act === "next") {
      stop();
      if (s.at === null) s.at = -1;
      return step();
    } else if (b.dataset.act === "close") s.file = null;
    else if (b.dataset.file) {
      s.file = s.file?.path === b.dataset.file && s.file.f === b.dataset.f ? null : { f: b.dataset.f, path: b.dataset.file };
      paint();
      return s.file && el.querySelector(".viewer")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } else s.sel[b.dataset.f] = Number(b.dataset.i);
    paint();
  };
  el.onkeydown = (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("fl-step")) {
      e.preventDefault();
      e.target.click();
      el.querySelector(`.fl-step[data-f="${e.target.dataset.f}"][data-i="${e.target.dataset.i}"]`)?.focus();
    }
  };
  paint();
}

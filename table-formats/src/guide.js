// "Which format should I use?" Five questions, a recommendation with its reasons, and how to mix formats.
import { guide } from "./data.js";
import { progress, finishGuide } from "./progress.js";

const $ = (sel) => document.querySelector(sel);
const root = () => $("#view-guide");
const picks = {};

// Add up each format's points for the answers given. Exported for the tests.
export function recommend(answers) {
  const score = { delta: 0, iceberg: 0, hudi: 0 };
  const why = { delta: [], iceberg: [], hudi: [] };
  guide.questions.forEach((q, i) => {
    const a = q.options[answers[i]];
    if (!a) return;
    for (const [f, n] of Object.entries(a.points)) {
      score[f] += n;
      if (n >= 2 && a.why?.[f]) why[f].push(a.why[f]);
    }
  });
  const order = Object.keys(score).sort((a, b) => score[b] - score[a]);
  return { best: order[0], order, score, why, close: score[order[0]] - score[order[1]] <= 1 };
}

export function renderGuide() {
  const answered = guide.questions.every((_, i) => picks[i] != null);
  const r = recommend(picks);
  root().innerHTML = `
    <div class="page-head">
      <p class="kicker">Guide</p>
      <h1 class="h1-sm">Which table format <span class="hi">should you use?</span></h1>
      <p class="lede">All three give you ACID commits, time travel, and schema changes on files in object storage. They differ in what they make cheap. Answer five questions about your platform.</p>
    </div>
    <section class="scene">
      <div class="guide-qs">${guide.questions
        .map((q, i) => `<fieldset class="q"><legend>${i + 1}. ${q.q}</legend><div class="options">${q.options.map((o, j) => `<button class="opt${picks[i] === j ? " picked" : ""}" data-q="${i}" data-o="${j}">${o.label}</button>`).join("")}</div></fieldset>`)
        .join("")}</div>
      <div class="guide-result${answered ? " on" : ""}" aria-live="polite">${answered ? result(r) : `<p class="hint-text">${Object.keys(picks).length} of ${guide.questions.length} answered.</p>`}</div>
    </section>
    <section class="scene">
      <div class="scene-head"><span class="tag">Rules of thumb</span><h2>The short version</h2></div>
      <div class="rules">${guide.rules.map((x) => `<div class="rule" style="--fc:var(--f-${x.format})"><span class="fmt-dot"></span><strong>${x.title}</strong><p>${x.text}</p></div>`).join("")}</div>
    </section>
    <section class="scene">
      <div class="scene-head"><span class="tag">Side by side</span><h2>How they compare</h2></div>
      <div class="vt-wrap"><table class="cmp-table"><thead><tr><th></th><th>Delta Lake</th><th>Apache Iceberg</th><th>Apache Hudi</th></tr></thead><tbody>${guide.table.map(([k, ...v]) => `<tr><th>${k}</th>${v.map((x) => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    </section>
    <section class="scene">
      <div class="scene-head"><span class="tag">You don't have to pick just one</span><h2>Interoperability</h2></div>
      <div class="rules">${guide.interop.map((x) => `<div class="rule"><strong>${x.title}</strong><p>${x.text}</p><a href="${x.url}" target="_blank" rel="noopener">${x.link} ↗</a></div>`).join("")}</div>
      <p class="hint-text small">All three store data as Parquet. What differs is the metadata, which is why translating between them doesn't copy any data.</p>
    </section>`;
  root().onclick = (e) => {
    const b = e.target.closest("[data-q]");
    if (!b) return;
    picks[b.dataset.q] = Number(b.dataset.o);
    renderGuide();
    if (guide.questions.every((_, i) => picks[i] != null)) {
      finishGuide();
      root().querySelector(".guide-result").scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  };
}

function result(r) {
  const name = { delta: "Delta Lake", iceberg: "Apache Iceberg", hudi: "Apache Hudi" };
  const reasons = r.why[r.best].length ? r.why[r.best] : [guide.rules.find((x) => x.format === r.best).text];
  return `<div class="pick" style="--fc:var(--f-${r.best})">
    <p class="small-label">Our pick for you</p>
    <h3><span class="fmt-dot"></span>${name[r.best]}</h3>
    <ul>${reasons.map((x) => `<li>${x}</li>`).join("")}</ul>
    ${r.close ? `<p class="hint-text small">It's close: ${name[r.order[1]]} would also work well. When it's this close, pick what your team and engines already know, and use the interop options below to share with the rest.</p>` : ""}
    <div class="score-bars">${r.order.map((f) => `<div class="sb"><span>${name[f]}</span><span class="sb-bar"><i style="width:${Math.max(4, (r.score[f] / Math.max(1, r.score[r.best])) * 100)}%;background:var(--f-${f})"></i></span><span class="num">${r.score[f]}</span></div>`).join("")}</div>
  </div>`;
}

export { progress };

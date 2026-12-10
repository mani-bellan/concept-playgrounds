// The Course tab: chapter list and one chapter at a time.
import { chapters } from "./chapters.js";
import { incidents } from "./data.js";
import { labs } from "./labs-data.js";
import { progress, answerQuiz, chapterDone, onChange } from "./progress.js";

const $ = (sel) => document.querySelector(sel);
const root = () => $("#view-course");

export function renderCourse(arg) {
  const n = Number(arg);
  if (n >= 1 && n <= chapters.length) return renderChapter(n - 1);
  root().innerHTML = `
    <div class="page-head">
      <p class="kicker">Course · about ${chapters.reduce((m, c) => m + c.minutes, 0)} minutes, plus labs</p>
      <h1 class="h1-sm">From folders of Parquet to <span class="hi">choosing a format.</span></h1>
      <p class="lede">Each chapter is a short lesson with an everyday example and a data engineering example, the primary source to read next, incidents to practise in the browser, a 2-question check, and a lab that builds a real table on your machine.</p>
    </div>
    <ol class="chapter-list">${chapters
      .map((c, i) => `<li><a class="chapter-card${chapterDone(i) ? " done" : ""}" href="#course/${i + 1}">
        <span class="ch-no num">${i + 1}</span>
        <div><strong>${c.title}</strong><span>${c.minutes} min · ${c.warmup ? "warm-up" : `${c.incidents.length} incident${c.incidents.length > 1 ? "s" : ""}`} · Lab ${c.lab}${progress.labs.includes(c.lab) ? " ✓" : ""}</span></div>
        <span class="pill${chapterDone(i) ? " ok" : ""}">${chapterDone(i) ? "Done" : "Start"}</span>
      </a></li>`)
      .join("")}</ol>
    <p class="hint-text small">Coming next: catalogs (Unity Catalog, Polaris, Glue), change data feeds and incremental reads, and clustering and Z-ordering.</p>`;
}

function renderChapter(i) {
  const c = chapters[i];
  const lab = labs.find((l) => l.id === c.lab);
  const labDone = progress.labs.includes(lab.id);
  root().innerHTML = `
    <a class="back" href="#course">← All chapters</a>
    <article class="chapter">
      <p class="kicker">Chapter ${i + 1} of ${chapters.length} · ${c.minutes} min</p>
      <h1 class="h1-sm">${c.title}</h1>
      <p class="lede">${c.lesson}</p>
      <a class="watch" href="${c.read[1]}" target="_blank" rel="noopener"><span class="play" aria-hidden="true">≡</span><span><strong>Read next: ${c.read[0]}</strong><span>About ${c.read[3]} min · ${c.read[2]} · free</span></span><span class="ext" aria-hidden="true">↗</span></a>
      <div class="examples">
        <div><span class="small-label">Everyday</span><p>${c.everyday}</p></div>
        <div><span class="small-label">In data engineering</span><p>${c.data}</p></div>
      </div>
      <div class="takeaway"><strong>Takeaway</strong><p>${c.takeaway}</p></div>
      <h2 class="h2">Practise it</h2>
      <div class="practice">${c.warmup ? `<a class="case-card mini${progress.warmup ? " closed" : ""}" href="#warmup"><span class="case-no num">★</span><strong>Warm-up: one table, three formats</strong><span class="case-st">${progress.warmup ? '<span class="pill ok">Done</span>' : '<span class="pill">Open</span>'}</span></a>` : ""}${c.flows ? `<a class="case-card mini" href="#sandbox/flows"><span class="case-no num">→</span><strong>Write flows <span class="case-ch">insert, update, and delete, step by step in all three formats</span></strong><span class="case-st"><span class="pill">Watch</span></span></a>` : ""}${c.playground ? `<a class="case-card mini" href="#sandbox/playground"><span class="case-no num">▦</span><strong>Side-by-side playground <span class="case-ch">run every operation and open the files it writes</span></strong><span class="case-st"><span class="pill">Try</span></span></a>` : ""}${c.puzzle ? `<a class="case-card mini" href="#play/puzzle"><span class="case-no num">#</span><strong>Test yourself: today's puzzle <span class="case-ch">name the format, operation, and write mode from the files a commit left</span></strong><span class="case-st"><span class="pill">Play</span></span></a>` : ""}${c.query ? `<a class="case-card mini" href="#sandbox/query"><span class="case-no num">▶</span><strong>Follow one query <span class="case-ch">from metadata to data files, step by step</span></strong><span class="case-st"><span class="pill">Watch</span></span></a>` : ""}${c.compare ? `<a class="case-card mini" href="#sandbox/compare"><span class="case-no num">⇄</span><strong>Copy-on-write vs merge-on-read <span class="case-ch">files rewritten, files read, storage</span></strong><span class="case-st"><span class="pill">Try</span></span></a><a class="case-card mini${progress.guide ? " closed" : ""}" href="#guide"><span class="case-no num">?</span><strong>Which format should I use? <span class="case-ch">five questions</span></strong><span class="case-st">${progress.guide ? '<span class="pill ok">Done</span>' : '<span class="pill">Open</span>'}</span></a>` : ""}${c.incidents
        .map((id) => {
          const k = incidents.find((x) => x.id === id);
          const p = progress.incidents[id];
          return `<a class="case-card mini${p ? " closed" : ""}" href="#incidents/${id}"><span class="case-no num">${id}</span><strong>${k.title}</strong><span class="case-st">${p ? '<span class="pill ok">Resolved</span>' : '<span class="pill">Open</span>'}</span></a>`;
        })
        .join("")}<a class="case-card mini${labDone ? " closed" : ""}" href="#labs/${lab.id}"><span class="case-no num">L${lab.id}</span><strong>Lab ${lab.id}: ${lab.title} <span class="case-ch">a real table, in PySpark · ${lab.minutes} min</span></strong><span class="case-st">${labDone ? '<span class="pill ok">Unlocked</span>' : '<span class="pill">Open</span>'}</span></a></div>
      <h2 class="h2">Check yourself</h2>
      <div class="quiz">${c.quiz.map((q, qi) => quizHtml(i, q, qi)).join("")}</div>
      <p class="sources">Sources: ${c.sources.map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`).join(" · ")}</p>
      <div class="case-nav">
        ${i > 0 ? `<a class="btn ghost" href="#course/${i}">← Chapter ${i}</a>` : "<span></span>"}
        ${i < chapters.length - 1 ? `<a class="btn" href="#course/${i + 2}">Chapter ${i + 2} →</a>` : '<a class="btn" href="#sandbox">Open the sandbox →</a>'}
      </div>
    </article>`;
  root().querySelector(".quiz").onclick = (e) => {
    const b = e.target.closest(".opt");
    if (!b || b.disabled) return;
    const qi = Number(b.dataset.q);
    const picked = Number(b.dataset.i);
    answerQuiz(i, qi, picked === c.quiz[qi].answer);
    b.closest(".quiz-q").outerHTML = quizHtml(i, c.quiz[qi], qi, picked);
  };
}

function quizHtml(ch, q, qi, picked = null) {
  const done = `${ch}-${qi}` in progress.quiz;
  const show = picked ?? (done ? q.answer : null);
  return `<div class="quiz-q"><p class="guess-q">${qi + 1}. ${q.q}</p><div class="options">${q.options
    .map((o, i) => `<button class="opt${show === null ? "" : i === q.answer ? " right" : i === show ? " wrong" : ""}" data-q="${qi}" data-i="${i}"${show === null ? "" : " disabled"}>${o}</button>`)
    .join("")}</div></div>`;
}

onChange(() => {
  if (location.hash === "#course") renderCourse();
});

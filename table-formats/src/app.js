// Entry point: theme toggle, the home page (live hero, warm-up, glossary), and routing.
import { warmup, glossary } from "./data.js";
import { progress, finishWarmup } from "./progress.js";
import { renderIncidents, openIncident } from "./incidents.js";
import { renderCourse } from "./course.js";
import { renderSandbox } from "./sandbox.js";
import { renderGuide } from "./guide.js";
import { renderLabs } from "./labs.js";
import { initProfile } from "./profile.js";
import { createPlayground, tag, mid } from "./playground.js";
import { createTable, FORMATS, NAMES } from "./formats.js";
import { guessBlock, esc, reduced } from "./ui.js";

const $ = (sel) => document.querySelector(sel);

$("#theme-btn").addEventListener("click", () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("tx-theme", theme);
});

/* Hero: the same operations, over and over, and what each format writes for them. */
const HERO_OPS = [
  ["UPDATE o-1002", { type: "update", id: "o-1002", set: { status: "delivered" } }],
  ["DELETE o-1005", { type: "delete", id: "o-1005" }],
  ["INSERT 2 orders", { type: "insert", rows: [{ order_id: "o-1007", customer: "ana", amount: 120, status: "placed", order_date: "2026-12-03" }, { order_id: "o-1008", customer: "mei", amount: 80, status: "placed", order_date: "2026-12-03" }] }],
  ["ADD COLUMN tip", { type: "addColumn", name: "tip" }],
];
function startHero() {
  let i = 0;
  let tables;
  const show = () => {
    if (i % HERO_OPS.length === 0) tables = Object.fromEntries(FORMATS.map((f) => [f, createTable(f, "mor")]));
    const [label, op] = HERO_OPS[i % HERO_OPS.length];
    const cols = FORMATS.map((f) => {
      const t = tables[f];
      const r = t.apply(op);
      const files = r.written.map((p) => t.reg.get(p)).filter((x) => t.status(x) !== "house");
      return `<div class="hero-col" style="--fc:var(--f-${f})"><p class="small-label"><span class="fmt-dot"></span>${NAMES[f]}</p>${files
        .map((x) => {
          const [tg, cls] = tag(f, x);
          return `<div class="ft-file fresh hero-file"><span class="ft-tag ${cls}">${tg}</span><span class="ft-name num" title="${esc(x.path)}">${esc(mid(x.path.split("/").pop() || x.path, 26))}</span></div>`;
        })
        .join("") || '<p class="hint-text small">nothing</p>'}</div>`;
    }).join("");
    $("#hero-sim").innerHTML = `<pre class="code hero-sql">${label}</pre><div class="hero-cols">${cols}</div>`;
    i++;
  };
  show();
  if (!reduced) setInterval(() => $("#view-home").classList.contains("active") && show(), 3200);
}

/* Warm-up: guess, then try a few operations on the same table in all three formats. */
function initWarmup() {
  let tries = 0;
  const pg = () =>
    createPlayground($("#wu-pg"), {
      compact: true,
      mode: "mor",
      actions: ["update", "delete", "insert", "compact"],
      onAction: () => {
        tries++;
        if (tries >= 2 && !progress.warmup) finishWarmup();
        if (progress.warmup) {
          $("#wu-recap").hidden = false;
          $("#wu-status").innerHTML = `<span class="stamp">COMMITTED</span><span class="hint-text">Three formats, the same rows, three very different sets of files.</span>`;
        }
      },
    });
  guessBlock($("#wu-guess"), warmup.guess.q, warmup.guess.options, warmup.guess.answer, warmup.guess.explain, () => {
    $("#wu-play").hidden = false;
  }, progress.warmup ? warmup.guess.answer : null);
  $("#wu-play").hidden = !progress.warmup;
  $("#wu-recap").hidden = !progress.warmup;
  $("#wu-status").innerHTML = progress.warmup ? "" : `<span class="hint-text">Pick an order, then update or delete it. Watch what lands in each column.</span>`;
  pg();
}

/* Routing: #home, #warmup, #glossary, #course/2, #incidents/03, #sandbox/query, #guide, #labs/2 */
const VIEWS = ["course", "incidents", "sandbox", "guide", "labs"];
function route() {
  const [view, arg] = (location.hash.slice(1) || "home").split("/");
  const name = VIEWS.includes(view) ? view : "home";
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === name));
  if (name === "course") renderCourse(arg);
  if (name === "incidents") arg ? openIncident(arg) : renderIncidents();
  if (name === "sandbox") renderSandbox(arg);
  if (name === "guide") renderGuide();
  if (name === "labs") renderLabs(arg);
  if (view === "warmup" || view === "glossary") $(`#${view}`).scrollIntoView();
  else if (!((name === "labs" || name === "sandbox") && arg)) window.scrollTo(0, 0);
}

$("#glossary-list").innerHTML = `<table class="gloss"><thead><tr><th>The idea</th><th><span class="fmt-dot" style="--fc:var(--f-delta)"></span>Delta Lake</th><th><span class="fmt-dot" style="--fc:var(--f-iceberg)"></span>Iceberg</th><th><span class="fmt-dot" style="--fc:var(--f-hudi)"></span>Hudi</th></tr></thead><tbody>${glossary
  .map(([idea, d, i, h, plain]) => `<tr><th>${idea}<span>${plain}</span></th><td>${d}</td><td>${i}</td><td>${h}</td></tr>`)
  .join("")}</tbody></table>`;
startHero();
initWarmup();
initProfile();
addEventListener("hashchange", route);
route();

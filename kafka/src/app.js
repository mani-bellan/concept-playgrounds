// Entry point: theme toggle, the home page (live topic, warm-up, glossary), and routing.
import { warmup, glossary } from "./data.js";
import { progress, finishWarmup } from "./progress.js";
import { renderIncidents, openIncident } from "./incidents.js";
import { renderCourse } from "./course.js";
import { renderSandbox, createSim } from "./sandbox.js";
import { renderLabs } from "./labs.js";
import { initProfile } from "./profile.js";
import { guessBlock } from "./ui.js";

const $ = (sel) => document.querySelector(sel);

$("#theme-btn").addEventListener("click", () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("kk-theme", theme);
});

/* Warm-up: one log, three apps, each with its own offset. */
const W = { log: 4, offsets: { kitchen: 4, billing: 4, analytics: 4 }, down: false, missed: 0, guessed: progress.warmup, done: progress.warmup };
const WINDOW = 16;

function paintWarmup() {
  const first = Math.max(0, W.log - WINDOW);
  const cells = Array.from({ length: W.log - first }, (_, i) => `<span class="cell keyed" style="--c:var(--k${(first + i) % 8})">${first + i}</span>`).join("");
  $("#wu-log").innerHTML = `<div class="app log-row"><div class="app-name"><b>orders topic</b><span>one partition</span></div><div class="cells">${cells}</div><div class="app-stat num">next offset ${W.log}</div></div>`;
  $("#wu-apps").innerHTML = warmup.apps
    .map((a) => {
      const off = W.offsets[a.id];
      const lag = W.log - off;
      const down = a.id === "analytics" && W.down;
      const pos = Math.max(0, off - first);
      return `<div class="app${down ? " down" : ""}">
        <div class="app-name"><b>${a.name}</b><span>${a.note}</span></div>
        <div class="track"><span class="bookmark" style="--pos:${pos}" title="offset ${off}"></span></div>
        <div class="app-stat num">${down ? "DOWN · " : ""}offset ${off} · lag ${lag}</div>
      </div>`;
    })
    .join("");
  $("#wu-toggle").textContent = W.down ? "Bring Analytics back" : "Take Analytics down";
  $("#wu-toggle").classList.toggle("danger", !W.down);
}

function warmupStatus() {
  if (W.done) {
    $("#wu-status").innerHTML = `<span class="stamp">CAUGHT UP</span><span class="hint-text">Analytics read every order it missed, from its own bookmark. Nobody resent anything.</span>`;
    $("#wu-recap").hidden = false;
  } else if (W.down) $("#wu-status").innerHTML = `<span class="hint-text">Analytics is down. Place a few orders and watch the other two keep reading.</span>`;
  else if (W.missed) $("#wu-status").innerHTML = `<span class="hint-text">Analytics is back and catching up…</span>`;
  else $("#wu-status").innerHTML = `<span class="hint-text">Take Analytics down, place some orders, then bring it back.</span>`;
}

function initWarmup() {
  guessBlock($("#wu-guess"), warmup.guess.q, warmup.guess.options, warmup.guess.answer, warmup.guess.explain, () => {
    W.guessed = true;
    $("#wu-play").hidden = false;
  }, progress.warmup ? warmup.guess.answer : null);
  $("#wu-play").hidden = !W.guessed;
  $("#wu-order").onclick = () => {
    W.log++;
    if (W.down) W.missed++;
    paintWarmup();
  };
  $("#wu-toggle").onclick = () => {
    W.down = !W.down;
    paintWarmup();
    warmupStatus();
  };
  setInterval(() => {
    if (!$("#view-home").classList.contains("active")) return;
    let moved = false;
    for (const a of warmup.apps) {
      if (a.id === "analytics" && W.down) continue;
      if (W.offsets[a.id] < W.log) {
        W.offsets[a.id]++;
        moved = true;
      }
    }
    if (!W.done && W.guessed && W.missed > 0 && !W.down && W.offsets.analytics === W.log) {
      W.done = true;
      finishWarmup();
    }
    if (moved) paintWarmup();
    warmupStatus();
  }, 600);
  paintWarmup();
  warmupStatus();
}

/* Routing: #home, #warmup, #course, #course/2, #incidents, #incidents/03, #sandbox, #labs, #labs/2 */
const VIEWS = ["course", "incidents", "sandbox", "labs"];
function route() {
  const [view, arg] = (location.hash.slice(1) || "home").split("/");
  const name = VIEWS.includes(view) ? view : "home";
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === name));
  if (name === "course") renderCourse(arg);
  if (name === "incidents") arg ? openIncident(arg) : renderIncidents();
  if (name === "sandbox") renderSandbox();
  if (name === "labs") renderLabs(arg);
  if (view === "warmup" || view === "glossary") $(`#${view}`).scrollIntoView();
  else if (!(name === "labs" && arg)) window.scrollTo(0, 0);
}

$("#glossary-list").innerHTML = glossary.map(([t, d]) => `<details class="term"><summary>${t}</summary><p>${d}</p></details>`).join("");
createSim($("#hero-sim"), { compact: true, start: { partitions: 3, consumers: 2, rate: 5, capacity: 3 } });
initWarmup();
initProfile();
addEventListener("hashchange", route);
route();

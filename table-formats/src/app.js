// Entry point: theme toggle, the home page (daily puzzle, warm-up, glossary), and routing.
import { warmup, glossary } from "./data.js";
import { progress, finishWarmup } from "./progress.js";
import { renderIncidents, openIncident } from "./incidents.js";
import { renderCourse } from "./course.js";
import { renderSandbox } from "./sandbox.js";
import { renderGuide } from "./guide.js";
import { renderLabs } from "./labs.js";
import { initProfile } from "./profile.js";
import { createPlayground } from "./playground.js";
import { initDaily, teaser } from "./daily.js";
import { renderTycoon } from "./tycoon-view.js";
import { guessBlock } from "./ui.js";

const $ = (sel) => document.querySelector(sel);

$("#theme-btn").addEventListener("click", () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("tx-theme", theme);
});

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

/* Routing: #home, #warmup, #glossary, #play/puzzle, #play/tycoon, #course/2, #incidents/03, #sandbox/query, #guide, #labs/2 */
const VIEWS = ["play", "course", "incidents", "sandbox", "guide", "labs"];
function route() {
  let [view, arg] = (location.hash.slice(1) || "home").split("/");
  if (view === "tycoon" || view === "puzzle") [view, arg] = ["play", view]; // older links
  const name = VIEWS.includes(view) ? view : "home";
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === name));
  if (name === "home") $("#teaser").innerHTML = teaser();
  if (name === "play") renderTycoon($("#tycoon"));
  if (name === "course") renderCourse(arg);
  if (name === "incidents") arg ? openIncident(arg) : renderIncidents();
  if (name === "sandbox") renderSandbox(arg);
  if (name === "guide") renderGuide();
  if (name === "labs") renderLabs(arg);
  if (view === "warmup" || view === "glossary") $(`#${view}`).scrollIntoView();
  else if (name === "play" && arg) $(`#${arg}`)?.scrollIntoView();
  else if (!((name === "labs" || name === "sandbox") && arg)) window.scrollTo(0, 0);
}

$("#glossary-list").innerHTML = `<table class="gloss"><thead><tr><th>The idea</th><th><span class="fmt-dot" style="--fc:var(--f-delta)"></span>Delta Lake</th><th><span class="fmt-dot" style="--fc:var(--f-iceberg)"></span>Iceberg</th><th><span class="fmt-dot" style="--fc:var(--f-hudi)"></span>Hudi</th></tr></thead><tbody>${glossary
  .map(([idea, d, i, h, plain]) => `<tr><th>${idea}<span>${plain}</span></th><td>${d}</td><td>${i}</td><td>${h}</td></tr>`)
  .join("")}</tbody></table>`;
initDaily($("#daily"));
initWarmup();
initProfile();
addEventListener("hashchange", route);
route();

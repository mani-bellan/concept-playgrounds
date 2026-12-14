// Entry point: the Story / Real names switch, the library card, and routing between rooms.
//   #plan, #room/stacks, #room/desk, #room/desk/write, #room/map, ...
import { ORDER, rooms } from "./data.js";
import { state, t, setMode, visit, roomNumber, esc } from "./ui.js";
import { renderPlan } from "./plan.js";
import { renderDesk } from "./desk.js";
import { renderStacks } from "./stacks.js";
import { renderMap } from "./maproom.js";
import { renderReading } from "./reading.js";
import { renderVault } from "./vault.js";
import { renderAnnex } from "./annex.js";

const $ = (sel) => document.querySelector(sel);
const ROOMS = { stacks: renderStacks, desk: renderDesk, reading: renderReading, vault: renderVault, annex: renderAnnex, map: renderMap };

function paintChrome() {
  document.querySelectorAll(".lever button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === state.mode)));
  $("#card").innerHTML = ORDER.map((id) => `<i class="${state.visited.has(id) ? "on" : ""}" title="${esc(rooms[id].name[0])}"></i>`).join("");
  $("#card").setAttribute("aria-label", `${state.visited.size} of ${ORDER.length} rooms visited`);
}

function route() {
  const [view, id, arg] = (location.hash.slice(1) || "plan").split("/");
  const main = $("#main");
  if (view === "room" && rooms[id]) {
    visit(id);
    const r = rooms[id];
    const next = ORDER[(ORDER.indexOf(id) + 1) % ORDER.length];
    document.title = `${r.name[0]} · Lake Library`;
    main.innerHTML = `
      <nav class="crumbs"><a href="#plan">← Floor plan</a></nav>
      <header class="room-head">
        <h1><span class="num">${roomNumber(id)}</span>${esc(t(r.name))}</h1>
        <figure class="quip-card">
          <img src="assets/librarian.webp" alt="" width="480" height="640" />
          <blockquote>“${esc(r.quote)}”</blockquote>
        </figure>
      </header>
      <div id="room"></div>
      <footer class="room-foot"><a class="btn ghost" href="#room/${next}">Next: ${esc(t(rooms[next].name))} →</a></footer>`;
    ROOMS[id](main.querySelector("#room"), arg); // each room writes its own opening sentence
  } else {
    document.title = "Lake Library · How data catalogs work";
    main.innerHTML = `<div id="room"></div>`;
    renderPlan(main.querySelector("#room"));
  }
  paintChrome();
}

document.querySelectorAll(".lever button").forEach((b) => b.addEventListener("click", () => {
  setMode(b.dataset.mode);
  const y = scrollY;
  route();
  scrollTo(0, y);
  document.querySelector(`.lever [data-mode="${state.mode}"]`).focus();
}));

let last = "";
addEventListener("hashchange", () => {
  const room = location.hash.split("/").slice(0, 2).join("/");
  route();
  if (room !== last) scrollTo(0, 0);
  last = room;
});
route();

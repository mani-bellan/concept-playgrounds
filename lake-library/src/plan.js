// The floor plan: six rooms in reading order, each with a plain sentence and a quip from the librarian.
import { ORDER, rooms, legend } from "./data.js";
import { state, t, real, roomNumber, esc } from "./ui.js";

const BADGE = { stacks: [54, 52], desk: [340, 309], reading: [570, 49], vault: [340, 209], annex: [570, 309], map: [340, 49] };

const PLAN = `
  <svg viewBox="0 0 800 456" role="group" aria-label="Floor plan of the library" class="plan-svg">
    <defs>
      <pattern id="books" width="9" height="12" patternUnits="userSpaceOnUse"><rect width="9" height="12" fill="#8c5a2e"/><rect x="1" y="1" width="3" height="11" fill="#b5462f"/><rect x="5" y="2" width="3" height="10" fill="#3f6b4a"/></pattern>
      <pattern id="tiles" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M16 0H0V16" fill="none" stroke="#d6c59f"/></pattern>
      <marker id="ar" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10Z" fill="#c2362b"/></marker>
    </defs>
    <rect x="14" y="14" width="772" height="412" fill="url(#tiles)"/>

    <g class="room" data-r="stacks" tabindex="0" role="button">
      <rect class="fill" x="20" y="20" width="290" height="400"/>
      <g><rect x="48" y="110" width="232" height="12" fill="url(#books)"/><rect x="48" y="152" width="232" height="12" fill="url(#books)"/><rect x="48" y="194" width="232" height="12" fill="url(#books)"/><rect x="48" y="236" width="232" height="12" fill="url(#books)"/><rect x="48" y="278" width="232" height="12" fill="url(#books)"/>
        <g fill="#fbf6ea" stroke="#a89068" stroke-width=".8"><rect x="70" y="330" width="16" height="11" transform="rotate(14 78 335)"/><rect x="120" y="356" width="16" height="11" transform="rotate(-20 128 361)"/><rect x="250" y="130" width="16" height="11" transform="rotate(8 258 135)"/></g></g>
      <text x="70" y="60" font-size="24" font-style="italic" fill="#2b2118" data-l="stacks-n"></text>
      <text x="70" y="82" font-size="12" font-family="Courier Prime, Courier New, monospace" fill="#6b5a48" data-l="stacks-s"></text>
    </g>
    <g class="room" data-r="map" tabindex="0" role="button">
      <rect class="fill" x="310" y="20" width="230" height="160"/>
      <g transform="translate(490 124) scale(.75)" fill="none" stroke="#7a4b24" stroke-width="1.8"><circle r="38" fill="#e3d2ab"/><ellipse rx="16" ry="38"/><ellipse rx="32" ry="38"/><path d="M-38 0H38M-34 -16H34M-34 16H34"/><path d="M0 38v12M-16 52h32" stroke-width="3"/></g>
      <text x="356" y="56" font-size="22" font-style="italic" fill="#2b2118" data-l="map-n"></text>
      <text x="356" y="76" font-size="12" font-family="Courier Prime, Courier New, monospace" fill="#6b5a48" data-l="map-s"></text>
    </g>
    <g class="room" data-r="vault" tabindex="0" role="button">
      <rect class="fill" x="310" y="180" width="230" height="100"/>
      <g transform="translate(508 250) scale(.7)"><circle r="32" fill="#c9b07a" stroke="#7a4b24" stroke-width="3"/><circle r="10" fill="none" stroke="#7a4b24" stroke-width="2.5"/><path d="M0-10V-26M0 10V26M-10 0H-26M10 0H26" stroke="#7a4b24" stroke-width="3"/></g>
      <text x="356" y="216" font-size="22" font-style="italic" fill="#2b2118" data-l="vault-n"></text>
      <text x="356" y="236" font-size="12" font-family="Courier Prime, Courier New, monospace" fill="#6b5a48" data-l="vault-s"></text>
    </g>
    <g class="room" data-r="desk" tabindex="0" role="button">
      <rect class="fill" x="310" y="280" width="230" height="140"/>
      <path d="M350 400 Q425 340 500 400" fill="none" stroke="#7a4b24" stroke-width="12" stroke-linecap="round"/><circle cx="425" cy="360" r="9" fill="#2b2118"/>
      <text x="356" y="316" font-size="22" font-style="italic" fill="#2b2118" data-l="desk-n"></text>
      <text x="356" y="336" font-size="12" font-family="Courier Prime, Courier New, monospace" fill="#6b5a48" data-l="desk-s"></text>
    </g>
    <g class="room" data-r="reading" tabindex="0" role="button">
      <rect class="fill" x="540" y="20" width="240" height="260"/>
      <g fill="#a8713d"><rect x="580" y="130" width="160" height="22" rx="3"/><rect x="580" y="205" width="160" height="22" rx="3"/></g>
      <g fill="#7a4b24"><circle cx="600" cy="118" r="6"/><circle cx="680" cy="118" r="6"/><circle cx="640" cy="164" r="6"/><circle cx="720" cy="164" r="6"/><circle cx="620" cy="193" r="6"/><circle cx="700" cy="193" r="6"/><circle cx="640" cy="239" r="6"/></g>
      <g font-family="Courier Prime, Courier New, monospace" font-size="10" fill="#2b2118"><text x="588" y="145">SPARK</text><text x="660" y="145">TRINO</text><text x="588" y="220">DUCKDB</text><text x="664" y="220">FLINK</text></g>
      <text x="586" y="56" font-size="22" font-style="italic" fill="#2b2118" data-l="reading-n"></text>
      <text x="586" y="76" font-size="12" font-family="Courier Prime, Courier New, monospace" fill="#6b5a48" data-l="reading-s"></text>
    </g>
    <g class="room" data-r="annex" tabindex="0" role="button">
      <rect class="fill" x="540" y="280" width="240" height="140"/>
      <g fill="none" stroke="#3f6b4a" stroke-width="3"><path d="M570 395H750"/><path d="M610 395 C630 358 660 358 680 358 H700 C720 358 730 378 740 395"/></g>
      <g fill="#3f6b4a"><circle cx="570" cy="395" r="5"/><circle cx="610" cy="395" r="5"/><circle cx="680" cy="395" r="5"/><circle cx="750" cy="395" r="5"/><circle cx="660" cy="359" r="5"/><circle cx="700" cy="358" r="5"/></g>
      <text x="586" y="316" font-size="22" font-style="italic" fill="#2b2118" data-l="annex-n"></text>
      <text x="586" y="336" font-size="12" font-family="Courier Prime, Courier New, monospace" fill="#6b5a48" data-l="annex-s"></text>
    </g>

    <g fill="none" stroke="#4f2f14" stroke-width="7" stroke-linecap="square">
      <path d="M20 20H780V420H460M390 420H20Z"/>
      <path d="M310 20V140M310 170V320M310 350V420"/>
      <path d="M540 20V200M540 230V340M540 370V420"/>
      <path d="M310 180H400M440 180H540M310 280H400M440 280H540M540 280H630M670 280H780"/>
    </g>

    <path d="M425 452 V430" stroke="#c2362b" stroke-width="3" marker-end="url(#ar)"/>
    <text x="440" y="450" font-size="11" font-family="Courier Prime, Courier New, monospace" fill="#c2362b">entrance</text>
    <g id="badges" font-family="Courier Prime, Courier New, monospace" font-size="13" text-anchor="middle"></g>
    <g id="start" transform="translate(150 360) rotate(-6)">
      <rect x="-4" y="-16" width="98" height="24" fill="#fbf6ea" stroke="#c2362b" stroke-width="1.5"/>
      <text x="45" y="1" font-size="13" text-anchor="middle" fill="#c2362b" font-family="Courier Prime, Courier New, monospace">START HERE</text>
    </g>
  </svg>`;

let selected = null;

export function renderPlan(root) {
  if (!selected) selected = ORDER.find((r) => !state.visited.has(r)) || "stacks";
  root.innerHTML = `
    <div class="planwrap">
      <div class="plan">${PLAN}</div>
      <aside class="note" aria-live="polite"></aside>
    </div>`;
  const svg = root.querySelector("svg");
  for (const id of ORDER) {
    svg.querySelector(`[data-l="${id}-n"]`).textContent = t(rooms[id].name);
    svg.querySelector(`[data-l="${id}-s"]`).textContent = t(rooms[id].sub);
    const g = svg.querySelector(`.room[data-r="${id}"]`);
    g.setAttribute("aria-label", `${roomNumber(id)}. ${t(rooms[id].name)}`);
    const pick = () => { selected = id; paint(root); };
    g.addEventListener("click", pick);
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
    g.addEventListener("dblclick", () => { location.hash = `room/${id}`; });
  }
  svg.querySelector("#badges").innerHTML = ORDER.map((id) => {
    const [x, y] = BADGE[id];
    const on = state.visited.has(id);
    return `<circle cx="${x}" cy="${y}" r="11" fill="${on ? "#c2362b" : "#fbf6ea"}" stroke="#c2362b" stroke-width="2"/><text x="${x}" y="${y + 4.5}" fill="${on ? "#fbf6ea" : "#c2362b"}">${roomNumber(id)}</text>`;
  }).join("");
  svg.querySelector("#start").style.display = state.visited.size ? "none" : "";
  paint(root);
}

function paint(root) {
  root.querySelectorAll(".room").forEach((g) => g.classList.toggle("sel", g.dataset.r === selected));
  const r = rooms[selected];
  const next = ORDER[(ORDER.indexOf(selected) + 1) % ORDER.length];
  root.querySelector(".note").innerHTML = `
    <h2>${roomNumber(selected)}. ${esc(t(r.name))}</h2>
    <p class="plain">${esc(r.plain)}</p>
    <blockquote class="quip">“${esc(r.quote)}”<cite>the librarian</cite></blockquote>
    <div class="row">
      <a class="btn" href="#room/${selected}">${r.open ? "Go inside" : "Peek inside"}</a>
      <button class="btn ghost" id="next-room">Next: ${esc(t(rooms[next].name))}</button>
    </div>
    ${r.open ? "" : `<p class="soon">This room is still being built.</p>`}
    <div class="legend">
      <div class="legend-t">${real() ? "What the story calls it" : "In this library"}</div>
      ${legend.map(([a, b]) => (real() ? `<div>${b} <b>=</b> ${a.toLowerCase()}</div>` : `<div>${a} <b>=</b> ${b}</div>`)).join("")}
    </div>`;
  root.querySelector("#next-room").addEventListener("click", () => {
    selected = next;
    paint(root);
    root.querySelector("#next-room").focus();
  });
}

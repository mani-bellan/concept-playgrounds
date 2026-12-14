// The Annex: a branch is a second bookmark in the same book. Publish by sliding Main forward.
import { annexSteps, annexNote, refNames, snapNames, rooms } from "./data.js";
import { t, real, esc } from "./ui.js";
import { stepper } from "./stepper.js";

const view = { step: 0 };
const X = { 7741: 9, 8120: 56 }; // where each snapshot's pages sit, in % of the stage
const COLOR = { main: "#c2362b", audit: "#3f6b4a", "eoy-2026": "#d9a441" };

export function renderAnnex(root) {
  root.innerHTML = `<p class="plain lead">${esc(rooms.annex.plain)}</p><div data-k="scene"></div>`;
  stepper(root.querySelector('[data-k="scene"]'), {
    steps: annexSteps,
    start: view.step,
    note: annexNote,
    stage: `<div class="stage annex" data-k="stage"></div>`,
    paint,
  });
}

function paint(st, step, root) {
  view.step = step;
  const { refs, snapshots } = st.state;
  const ribbons = (snap) => Object.entries(refs).filter(([, s]) => s === snap)
    .map(([name], i) => `<span class="ribbon" style="--c:${COLOR[name]}; --i:${i}">${esc(t(refNames[name]))}</span>`).join("");
  const page = (snap) => `
    <div class="snap ${snapshots.includes(snap) ? "" : "ghost"}" style="left:${X[snap]}%">
      ${ribbons(snap)}
      <div class="sheet"><small>${real() ? "snapshot" : "pages"}</small><b>${esc(t(snapNames[snap]))}</b><i></i><i></i><i></i>
        ${st.checking && snap === 8120 ? `<em class="stamp ok">${real() ? "AUDITED" : "TOTALS MATCH"}</em>` : ""}
      </div>
    </div>`;
  root.querySelector('[data-k="stage"]').innerHTML = `
    <div class="book-title">${real() ? "sales.orders" : "The orders book"}</div>
    ${snapshots.includes(8120) ? `<svg class="link" viewBox="0 0 100 10" preserveAspectRatio="none"><path d="M0 5H96" /><path d="M93 2L97 5L93 8" /></svg>` : ""}
    ${page(7741)}${page(8120)}
    <figure class="reader">
      <img src="assets/trino.webp" alt="Trino" width="475" height="640" />
      <figcaption>${real() ? "Trino reads main →" : "Trino’s dashboard follows Main →"}<b>${esc(t(snapNames[st.reader]))}</b></figcaption>
    </figure>`;
}

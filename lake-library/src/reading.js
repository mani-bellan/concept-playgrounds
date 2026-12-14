// The Reading room: three engines, three dialects, one question, one card.
import { engines, readingSteps, readingFiles, rooms, writers } from "./data.js";
import { META } from "./catalog.js";
import { t, real, esc } from "./ui.js";
import { stepper } from "./stepper.js";

const view = { step: 0 };

export function renderReading(root) {
  root.innerHTML = `<p class="plain lead">${esc(rooms.reading.plain)}</p><div data-k="scene"></div>`;
  stepper(root.querySelector('[data-k="scene"]'), {
    steps: readingSteps,
    start: view.step,
    stage: `
      <div class="reading" data-k="stage">
        <div class="booths">
          ${engines.map((e) => `
            <figure class="booth">
              <img src="${e.img}" alt="${e.name}" width="480" height="640" />
              <figcaption><b>${e.name}</b><span data-sub="${e.id}"></span></figcaption>
              <div class="said" data-said="${e.id}"></div>
            </figure>`).join("")}
        </div>
        <div class="one-catalog" data-k="one"></div>
      </div>`,
    paint,
  });
}

function paint(st, step, root) {
  view.step = step;
  const v = writers.final.version;
  root.querySelector('[data-k="stage"]').dataset.show = st.show;
  for (const e of engines) {
    root.querySelector(`[data-sub="${e.id}"]`).textContent = t(e.sub);
    const said = root.querySelector(`[data-said="${e.id}"]`);
    if (st.show === "ask") said.innerHTML = real() ? `<pre>${esc(e.ask[1])}</pre>` : `<q>${esc(e.ask[0].replace(/[“”]/g, ""))}</q>`;
    if (st.show === "request") said.innerHTML = real() ? `<pre>GET /v1/lake/namespaces/\n  sales/tables/orders</pre>` : `<q>Where is orders, and may I read it?</q>`;
    if (st.show === "card") said.innerHTML = `<div class="mini-card"><small>${real() ? "metadata-location" : "Orders: current edition"}</small><b>${real() ? META[v] : `no. ${v}`}</b></div>`;
    if (st.show === "files") said.innerHTML = `<div class="mini-card"><small>${real() ? "data files read" : "pages read"}</small><b>${readingFiles.length}</b><span>${real() ? "incl. dec04/00000-f1 (Flink’s)" : "incl. Flink’s new orders"}</span></div>`;
  }
  root.querySelector('[data-k="one"]').innerHTML = st.show === "ask"
    ? ""
    : `<span>${real() ? "one Iceberg REST catalog" : "one librarian"}</span>${st.show === "request" ? "" : `<b>${real() ? `sales.orders → ${META[v]}.metadata.json` : `the orders card says edition ${v}`}</b>`}`;
}

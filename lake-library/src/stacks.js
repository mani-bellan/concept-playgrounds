// The Stacks: guess how many files in the folder make up the table, then ask the librarian.
import { stacksCopy as C, rooms } from "./data.js";
import { stacks } from "./catalog.js";
import { t, esc } from "./ui.js";

const view = { guess: null, revealed: false };

export function renderStacks(root) {
  const files = stacks();
  const done = view.revealed;
  root.innerHTML = `
    <p class="plain lead">${esc(rooms.stacks.plain)}</p>
    <div class="stacks">
      <div class="ask">
        <p class="say">${esc(t(C.question))}</p>
        <div class="row" role="group" aria-label="Your guess">
          ${C.options.map((n) => `<button class="opt ${view.guess === n ? (n === C.answer ? "right" : "wrong") : ""}" data-n="${n}" ${done ? "disabled" : ""}>${n}</button>`).join("")}
        </div>
        ${done ? "" : `<button class="btn" id="reveal">${esc(t(C.reveal))}</button>`}
      </div>
      <ul class="pages ${done ? "done" : ""}">
        ${files.map((f, i) => `
          <li class="page ${done ? f.kind : ""}" style="--r:${[-2, 1.5, -1, 2, -1.5, 1][i % 6]}deg">
            <code>${esc(f.file)}</code>
            ${done ? `<span>${esc(t(C.kinds[f.kind]))}</span>` : ""}
          </li>`).join("")}
      </ul>
      ${done ? `<p class="plain after">${esc(t(C.after))}</p>` : ""}
    </div>`;
  root.querySelectorAll(".opt").forEach((b) => b.addEventListener("click", () => {
    view.guess = +b.dataset.n;
    view.revealed = true;
    renderStacks(root);
  }));
  root.querySelector("#reveal")?.addEventListener("click", () => { view.revealed = true; renderStacks(root); });
}

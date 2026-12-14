// The Vault: a pass opens one shelf until it expires, a grant decides who gets a pass at all,
// and bucket keys that skip the librarian skip her rules too.
import { vaultSteps, vaultNote, vaultLabels, shelves, rooms } from "./data.js";
import { folder } from "./catalog.js";
import { t, real, esc } from "./ui.js";
import { stepper } from "./stepper.js";

const view = { step: 0 };
const IMG = { spark: "assets/spark.webp", duckdb: "assets/duckdb.webp", sneak: "assets/sneak.webp" };
const GATE = {
  ok: ["Open", "200 OK"], denied: ["Locked", "403 AccessDenied"], expired: ["Expired", "ExpiredToken"], "no-pass": ["No pass", "403 Forbidden"],
};

export function renderVault(root) {
  root.innerHTML = `<p class="plain lead">${esc(rooms.vault.plain)}</p><div data-k="scene"></div>`;
  stepper(root.querySelector('[data-k="scene"]'), {
    steps: vaultSteps,
    start: view.step,
    note: vaultNote,
    stage: `
      <div class="stage vault" data-k="stage">
        <img class="bg" src="assets/vault.webp" alt="" width="1600" height="900" />
        ${shelves.map(([id], i) => `
          <div class="alcove a${i}" data-gate="${id}"><span class="plaque"></span><span class="gate-state"></span></div>`).join("")}
        <span class="tag clock" data-k="clock"></span>
        <figure class="librarian-inset" data-k="inset"><img src="assets/librarian.webp" alt="The librarian" width="480" height="640" /><span>Not on my list.</span></figure>
        <figure class="patron p-left" data-k="patron"><img alt="" width="480" height="640" /><figcaption><b></b><span></span></figcaption></figure>
        <div class="pass vpass" data-k="pass"><b></b><span></span><span></span></div>
      </div>`,
    paint,
  });
}

function paint(st, step, root) {
  view.step = step;
  const $ = (k) => root.querySelector(`[data-k="${k}"]`);
  for (const [id, story] of shelves) {
    const el = root.querySelector(`[data-gate="${id}"]`);
    el.querySelector(".plaque").textContent = real() ? folder(id).replace("s3://lake/", "").slice(0, -1) : story;
    const g = st.gates[id];
    el.dataset.state = g || "";
    el.querySelector(".gate-state").textContent = g ? t(GATE[g]) : "";
  }
  $("stage").dataset.mode = real() ? "real" : "story";
  $("clock").textContent = st.clock;
  $("inset").classList.toggle("show", !!st.refused);
  const p = $("patron");
  p.querySelector("img").src = IMG[st.who];
  p.querySelector("img").alt = vaultLabels[st.who][0];
  p.querySelector("b").textContent = vaultLabels[st.who][0];
  p.querySelector("span").textContent = real() ? vaultLabels[st.who][1] : st.who === "sneak" ? "skips the desk" : st.refused ? "turned away at the desk" : "with a pass from the desk";
  const pass = $("pass");
  pass.dataset.state = st.pass;
  pass.querySelector("b").textContent = real() ? "S3 CREDENTIALS" : "READ PASS";
  pass.querySelectorAll("span")[0].textContent = real() ? "sales/orders/*" : "orders shelf only";
  pass.querySelectorAll("span")[1].textContent = st.pass === "expired" ? (real() ? "expired" : "ran out at 12:07") : real() ? "expires 12:07" : "good until 12:07";
}

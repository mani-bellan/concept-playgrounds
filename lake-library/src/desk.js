// The Front desk: two scenes drawn over one painted room. Each step sets what the stage shows.
import { scenes, labels, card } from "./data.js";
import { META } from "./catalog.js";
import { t, real } from "./ui.js";
import { stepper } from "./stepper.js";

const townOrder = typeof window !== "undefined" && window.frameElement?.townOrder;
const view = { scene: "read", step: 0 };
const IMG = { spark: "assets/spark.webp", flink: "assets/flink.webp" };

const STAGE = `
  <div class="stage" data-k="stage">
    <img class="bg" src="assets/front-desk.webp" alt="" width="1600" height="900" />
    <div class="drawer" data-k="drawer"><span></span></div>
    <div class="pointer" data-k="pointer"><small></small><b></b></div>
    <img class="librarian" src="assets/librarian.webp" alt="The librarian" width="480" height="640" />
    <span class="tag tag-lib" data-k="tag-lib"></span>
    <img class="counter" src="assets/counter.webp" alt="" width="1600" height="296" />
    <div class="pass" data-k="pass"><b></b><span></span><span></span><i class="stamp ok">OK</i></div>
    <div class="slip slip-l" data-k="slip-l"><b></b><span></span><span class="base"></span><i class="stamp"></i></div>
    <div class="slip slip-r" data-k="slip-r"><b></b><span></span><span class="base"></span><i class="stamp"></i></div>
    <figure class="patron p-left" data-k="p-left"><img alt="" width="480" height="640" /><figcaption><b></b><span></span></figcaption></figure>
    <figure class="patron p-right" data-k="p-right"><img src="${IMG.spark}" alt="Spark" width="488" height="640" /><figcaption><b></b><span></span></figcaption></figure>
    <div class="bubble" data-k="bubble"></div>
  </div>`;

export function renderDesk(root, scene) {
  if (scene && scenes[scene] && scene !== view.scene) Object.assign(view, { scene, step: 0 });
  const s = scenes[view.scene];
  root.innerHTML = `
    <div class="tabs" role="tablist">
      ${Object.entries(scenes).map(([id, sc]) => `<a role="tab" href="#room/desk/${id}" aria-selected="${id === view.scene}">${sc.tab}</a>`).join("")}
    </div>
    <p class="plain lead">${s.plain}</p>
    <div data-k="scene"></div>`;
  stepper(root.querySelector('[data-k="scene"]'), {
    steps: s.steps,
    start: view.step,
    stage: STAGE,
    card: (townOrder && view.scene === "write" ? `<p class="aside" data-k="town-order" aria-live="polite"></p>` : "") +
      `<div class="idx" data-k="idx"></div>`,
    note: s.note,
    paint,
  });
}

function paint(st, step, root) {
  view.step = step;
  const $ = (k) => root.querySelector(`[data-k="${k}"]`);
  const W = view.scene === "write";
  const stage = $("stage");
  stage.dataset.scene = view.scene;
  stage.dataset.mode = real() ? "real" : "story";

  if (W && townOrder) {
    const { id, customer, city, amount, status } = townOrder;
    const visibility = st.stampR === 200 ? `Spark’s retry keeps this order alongside fixes to other orders in edition ${st.cur}.`
      : st.stampR === 409 ? `Spark’s rejected edit leaves this order visible in edition ${st.cur}.`
      : st.stampL === 200 ? `Readers of edition ${st.cur} can now see this order.`
      : `Flink has written the order, but readers of edition ${st.cur} can’t see it yet.`;
    $("town-order").textContent = `${id} · ${customer} in ${city} · ₹${amount.toLocaleString("en-IN")} · ${status}. ${visibility}`;
  }

  // The index card: the table's entry in the catalog.
  const [head, sub] = t(card.head);
  $("idx").innerHTML = `<div class="idx-h"><span>${head}</span><small>${sub}</small></div>` +
    card.rows.map(([key, s, r]) => {
      const [a, b] = real() ? r : s;
      return `<div class="idx-r ${st.hl === key ? "hl" : ""}"><span>${a}:</span><span>${typeof b === "function" ? b(st.cur) : b}</span></div>`;
    }).join("") + `<i class="hole"></i>`;

  $("tag-lib").textContent = t(labels.librarian);
  $("drawer").classList.toggle("open", !!st.drawer);
  $("drawer").querySelector("span").textContent = t(labels.drawer);
  $("pointer").querySelector("small").textContent = t(labels.pointer);
  $("pointer").querySelector("b").textContent = real() ? META[st.cur] : `no. ${st.cur}`;
  const pass = $("pass");
  const [p1, p2, p3] = t(labels.pass);
  pass.querySelector("b").textContent = p1;
  pass.querySelectorAll("span")[0].textContent = p2;
  pass.querySelectorAll("span")[1].textContent = p3;
  pass.classList.toggle("show", !W && !!st.pass);
  pass.classList.toggle("stamped", !W && !!st.pass);
  pass.classList.toggle("walk", !W && !!st.walk);

  for (const [k, what, stamp, base] of [["slip-l", labels.flinkWhat, st.stampL, 42], ["slip-r", labels.sparkWhat, st.stampR, st.baseR]]) {
    const el = $(k);
    el.querySelector("b").textContent = t(labels.slip);
    el.querySelector("span").textContent = W && townOrder && k === "slip-l" ? townOrder.id : t(what);
    el.querySelector(".base").textContent = real() ? `base: ${META[base]}` : `based on no. ${base}`;
    const s = el.querySelector(".stamp");
    s.className = "stamp" + (stamp ? (stamp === 409 ? " retry" : " ok") : "");
    s.textContent = !stamp ? "" : stamp === 409 ? (real() ? "409" : "RETRY") : real() ? "200 OK" : "ACCEPTED";
  }

  const left = $("p-left");
  const right = $("p-right");
  const who = W ? ["flink", "Flink"] : ["spark", "Spark"];
  left.querySelector("img").src = IMG[who[0]];
  left.querySelector("img").alt = who[1];
  left.querySelector("b").textContent = t(labels[who[0]]);
  left.querySelector("span").textContent = t(labels[who[0] + "Sub"]);
  left.classList.toggle("walk", !W && !!st.walk);
  right.querySelector("b").textContent = t(labels.spark);
  right.querySelector("span").textContent = t(labels.sparkSub);
  const bubble = $("bubble");
  bubble.textContent = st.bubble || "";
  bubble.classList.toggle("show", !W && !!st.bubble);
}

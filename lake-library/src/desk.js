// The Front desk: two scenes drawn over one painted room. Each step sets what the stage shows.
import { scenes, labels, card } from "./data.js";
import { META } from "./catalog.js";
import { state, t, real, setSlip, esc } from "./ui.js";

const view = { scene: "read", step: 0, all: false };
const IMG = { spark: "assets/spark.webp", flink: "assets/flink.webp" };

export function renderDesk(root, scene) {
  if (scene && scenes[scene] && scene !== view.scene) Object.assign(view, { scene, step: 0 });
  root.innerHTML = `
    <div class="tabs" role="tablist">
      ${Object.entries(scenes).map(([id, s]) => `<a role="tab" href="#room/desk/${id}" aria-selected="${id === view.scene}">${s.tab}</a>`).join("")}
    </div>
    <p class="plain lead" id="d-plain"></p>
    <div class="desk">
      <div class="stage-col">
        <div class="stage" id="stage">
          <img class="bg" src="assets/front-desk.webp" alt="" width="1600" height="900" />
          <div class="drawer" id="drawer"><span></span></div>
          <div class="pointer" id="pointer"><small></small><b></b></div>
          <img class="librarian" src="assets/librarian.webp" alt="The librarian" width="480" height="640" />
          <span class="tag tag-lib" id="tag-lib"></span>
          <img class="counter" src="assets/counter.webp" alt="" width="1600" height="296" />
          <div class="pass" id="pass"><b></b><span></span><span></span><i class="stamp ok">OK</i></div>
          <div class="slip slip-l" id="slip-l"><b></b><span></span><span class="base"></span><i class="stamp"></i></div>
          <div class="slip slip-r" id="slip-r"><b></b><span></span><span class="base"></span><i class="stamp"></i></div>
          <figure class="patron p-left" id="p-left"><img alt="" width="480" height="640" /><figcaption><b></b><span></span></figcaption></figure>
          <figure class="patron p-right" id="p-right"><img src="assets/spark.webp" alt="Spark" width="488" height="640" /><figcaption><b></b><span></span></figcaption></figure>
          <div class="bubble" id="bubble"></div>
        </div>
        <div class="controls">
          <div class="dots" id="dots"></div>
          <div class="row">
            <button class="link" id="allbtn"></button>
            <button class="btn ghost" id="back">Back</button>
            <button class="btn" id="next">Next</button>
          </div>
        </div>
      </div>
      <div class="side">
        <div id="one"><p class="say" id="say"></p><p class="guess" id="guess"></p></div>
        <ol class="all" id="all" hidden></ol>
        <div class="idx" id="idx"></div>
        <div>
          <button class="link" id="slipbtn"></button>
          <pre class="code" id="code" hidden></pre>
        </div>
        <p class="aside" id="note" hidden></p>
      </div>
    </div>`;

  const $ = (id) => root.querySelector("#" + id);
  $("next").addEventListener("click", () => { view.step = (view.step + 1) % steps().length; paint(root); });
  $("back").addEventListener("click", () => { view.step = Math.max(0, view.step - 1); paint(root); });
  $("allbtn").addEventListener("click", () => { view.all = !view.all; paint(root); $("allbtn").focus(); });
  $("all").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-k]");
    if (!b) return;
    view.step = +b.dataset.k;
    paint(root);
    $("all").querySelector(`[data-k="${view.step}"]`).focus();
  });
  $("slipbtn").addEventListener("click", () => { setSlip(!state.slip); paint(root); $("slipbtn").focus(); });
  root.querySelector(".desk").addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") $("next").click();
    if (e.key === "ArrowLeft") $("back").click();
  });
  paint(root);
}

const steps = () => scenes[view.scene].steps;

function paint(root) {
  const $ = (id) => root.querySelector("#" + id);
  const S = steps();
  const st = S[view.step];
  const W = view.scene === "write";
  const stage = $("stage");
  stage.dataset.scene = view.scene;
  stage.dataset.step = view.step;
  stage.dataset.mode = state.mode;

  $("d-plain").textContent = scenes[view.scene].plain;
  $("say").textContent = real() ? st.real : st.story;
  $("guess").textContent = st.guess ? t(st.guess) : "";
  $("one").hidden = view.all;
  $("all").hidden = !view.all;
  $("all").innerHTML = S.map((s, k) => `<li><button data-k="${k}" ${k === view.step ? 'aria-current="step"' : ""}>${esc(real() ? s.real : s.story)}</button></li>`).join("");
  $("allbtn").textContent = view.all ? "One step at a time" : "See all steps";
  $("dots").innerHTML = S.map((_, k) => `<i class="${k <= view.step ? "on" : ""}"></i>`).join("") + `<span>${view.step + 1} of ${S.length}</span>`;
  $("back").disabled = view.step === 0;
  $("next").textContent = view.step === S.length - 1 ? "Start over" : "Next";

  // The index card: the table's entry in the catalog.
  const [head, sub] = t(card.head);
  $("idx").innerHTML = `<div class="idx-h"><span>${head}</span><small>${sub}</small></div>` +
    card.rows.map(([key, s, r]) => {
      const [a, b] = real() ? r : s;
      return `<div class="idx-r ${st.hl === key ? "hl" : ""}"><span>${a}:</span><span>${typeof b === "function" ? b(st.cur) : b}</span></div>`;
    }).join("") + `<i class="hole"></i>`;
  $("slipbtn").textContent = state.slip ? "Hide the real request" : "Show the real request";
  $("slipbtn").setAttribute("aria-expanded", String(state.slip));
  $("code").hidden = !state.slip;
  $("code").innerHTML = st.slip;
  $("note").hidden = !(W && view.step === S.length - 1);
  $("note").textContent = scenes.write.note;

  // The stage.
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

  for (const [id, what, stamp, base] of [["slip-l", labels.flinkWhat, st.stampL, 42], ["slip-r", labels.sparkWhat, st.stampR, st.baseR]]) {
    const el = $(id);
    el.querySelector("b").textContent = t(labels.slip);
    el.querySelector("span").textContent = t(what);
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

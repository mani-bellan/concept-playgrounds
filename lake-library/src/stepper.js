// A scene told in steps: a stage on the left, the step's words, an optional card, and the real
// request on the right. Each room supplies the stage and paints it for the current step.
import { state, t, real, setSlip, esc } from "./ui.js";

export function stepper(root, { steps, stage, card = "", note = null, paint, start = 0 }) {
  let step = Math.min(start, steps.length - 1);
  let all = false;
  root.innerHTML = `
    <div class="scene">
      <div class="stage-col">
        ${stage}
        <div class="controls">
          <div class="dots" data-k="dots"></div>
          <div class="row">
            <button class="link" data-k="allbtn"></button>
            <button class="btn ghost" data-k="back">Back</button>
            <button class="btn" data-k="next">Next</button>
          </div>
        </div>
      </div>
      <div class="side">
        <div data-k="one"><p class="say" data-k="say"></p><p class="guess" data-k="guess"></p></div>
        <ol class="all" data-k="all" hidden></ol>
        ${card}
        <div>
          <button class="link" data-k="slipbtn"></button>
          <pre class="code" data-k="code" hidden></pre>
        </div>
        <p class="aside" data-k="note" hidden></p>
      </div>
    </div>`;
  const $ = (k) => root.querySelector(`[data-k="${k}"]`);
  const go = (k) => { step = k; draw(); };
  $("next").addEventListener("click", () => go((step + 1) % steps.length));
  $("back").addEventListener("click", () => go(Math.max(0, step - 1)));
  $("allbtn").addEventListener("click", () => { all = !all; draw(); $("allbtn").focus(); });
  $("all").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-n]");
    if (!b) return;
    go(+b.dataset.n);
    $("all").querySelector(`[data-n="${step}"]`).focus();
  });
  $("slipbtn").addEventListener("click", () => { setSlip(!state.slip); draw(); $("slipbtn").focus(); });
  root.querySelector(".scene").addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") $("next").click();
    if (e.key === "ArrowLeft") $("back").click();
  });

  function draw() {
    const st = steps[step];
    $("say").textContent = real() ? st.real : st.story;
    $("guess").textContent = st.guess ? t(st.guess) : "";
    $("one").hidden = all;
    $("all").hidden = !all;
    $("all").innerHTML = steps.map((s, k) => `<li><button data-n="${k}" ${k === step ? 'aria-current="step"' : ""}>${esc(real() ? s.real : s.story)}</button></li>`).join("");
    $("allbtn").textContent = all ? "One step at a time" : "See all steps";
    $("dots").innerHTML = steps.map((_, k) => `<i class="${k <= step ? "on" : ""}"></i>`).join("") + `<span>${step + 1} of ${steps.length}</span>`;
    $("back").disabled = step === 0;
    $("next").textContent = step === steps.length - 1 ? "Start over" : "Next";
    $("slipbtn").textContent = state.slip ? "Hide the real request" : "Show the real request";
    $("slipbtn").setAttribute("aria-expanded", String(state.slip));
    $("code").hidden = !state.slip;
    $("code").innerHTML = st.slip;
    $("note").hidden = !(note && step === steps.length - 1);
    if (note) $("note").textContent = note;
    paint(st, step, root);
  }
  draw();
}

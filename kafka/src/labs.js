// The Labs tab: run real Confluent Kafka locally, then paste the code each check prints.
import { labs } from "./labs-data.js";
import { progress, unlockLab, onChange, LAB_POINTS } from "./progress.js";

const $ = (sel) => document.querySelector(sel);
const root = () => $("#view-labs");
const REPO = "https://github.com/mani-bellan/concept-playgrounds/tree/main/kafka/labs";

const code = (text) => `<div class="cmd"><pre>${text}</pre><button class="link-btn copy" data-copy="${encodeURIComponent(text.replace(/<[^>]+>/g, ""))}">Copy</button></div>`;

export function renderLabs(focus) {
  root().innerHTML = `
    <div class="page-head">
      <p class="kicker">Labs · real Confluent Kafka on your laptop</p>
      <h1 class="h1-sm">Now do it for real, <span class="hi">in Python.</span></h1>
      <p class="lede">Five short labs, one per chapter. Each runs against a Confluent Kafka broker in Docker. Fill in the TODOs, run the check, and paste the code it prints to unlock the lab here. ${progress.labs.length} of ${labs.length} unlocked.</p>
    </div>
    <section class="scene setup">
      <div class="scene-head"><span class="tag">One-time setup · about 10 minutes</span><h2>You need Docker and Python 3.9 or newer.</h2></div>
      <ol class="setup-steps">
        <li><strong>Install Docker Desktop</strong> from <a href="https://docs.docker.com/get-started/get-docker/" target="_blank" rel="noopener">docker.com</a> and start it.</li>
        <li><strong>Get the labs</strong> (no Git needed):${code("npx degit mani-bellan/concept-playgrounds/kafka/labs kafka-labs\ncd kafka-labs")}<span class="hint-text small">Or download the repository from <a href="${REPO}" target="_blank" rel="noopener">GitHub</a> and open <code>kafka/labs</code>.</span></li>
        <li><strong>Start Kafka</strong> (one broker, KRaft mode):${code("docker compose up -d --wait")}</li>
        <li><strong>Install the Python client</strong>:${code("python3 -m venv .venv\nsource .venv/bin/activate        # Windows: .venv\\Scripts\\activate\npip install -r requirements.txt")}</li>
      </ol>
    </section>
    <div class="labs">${labs
      .map((l) => {
        const done = progress.labs.includes(l.id);
        return `<section class="lab-card${done ? " closed" : ""}" id="lab-${l.id}">
          <div class="lab-head"><span class="case-no num">L${l.id}</span><div><strong>${l.title}</strong><span class="case-ch">${l.minutes} min · chapter ${l.id + 1} · +${LAB_POINTS} pts</span></div>${done ? '<span class="pill ok">Unlocked</span>' : '<span class="pill">Locked</span>'}</div>
          <p>${l.does}</p>
          <p class="small-label">Edit <code>${l.file}</code>, then run</p>
          ${code(`python check.py ${l.id}`)}
          <form class="unlock" data-lab="${l.id}">
            <input name="code" placeholder="Paste your code" autocomplete="off" aria-label="Unlock code for lab ${l.id}" ${done ? `value="${l.code}" disabled` : ""}/>
            <button class="btn small" ${done ? "disabled" : ""}>Unlock</button>
            <span class="unlock-msg" aria-live="polite"></span>
          </form>
        </section>`;
      })
      .join("")}</div>
    <p class="hint-text small">Stuck? Each lab has a worked answer in <code>solutions/</code>. When you're done for the day: <code>docker compose down</code>.</p>`;

  root().onsubmit = (e) => {
    e.preventDefault();
    const f = e.target.closest(".unlock");
    const lab = unlockLab(f.code.value);
    const want = Number(f.dataset.lab);
    if (lab && lab.id === want) renderLabs(want);
    else f.querySelector(".unlock-msg").textContent = lab ? `That code is for lab ${lab.id}. It's unlocked now too.` : "That code doesn't match. Check the output of check.py.";
  };
  root().onclick = (e) => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    navigator.clipboard?.writeText(decodeURIComponent(b.dataset.copy));
    b.textContent = "Copied";
    setTimeout(() => (b.textContent = "Copy"), 1200);
  };
  if (focus != null) document.getElementById(`lab-${focus}`)?.scrollIntoView({ block: "center" });
}

onChange(() => {
  if (location.hash === "#labs") renderLabs();
});

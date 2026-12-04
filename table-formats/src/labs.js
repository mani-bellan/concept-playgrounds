// The Labs tab: build real Delta, Iceberg, and Hudi tables locally, then paste the code each check prints.
import { labs } from "./labs-data.js";
import { progress, unlockLab, onChange, LAB_POINTS } from "./progress.js";

const $ = (sel) => document.querySelector(sel);
const root = () => $("#view-labs");
const REPO = "https://github.com/mani-bellan/concept-playgrounds/tree/main/table-formats/labs";
const RAW = "https://raw.githubusercontent.com/mani-bellan/concept-playgrounds/main/table-formats/labs";
const CODESPACES = "https://codespaces.new/mani-bellan/concept-playgrounds?quickstart=1&devcontainer_path=.devcontainer%2Ftable-formats%2Fdevcontainer.json";

const code = (text) => `<div class="cmd"><pre>${text}</pre><button class="link-btn copy" data-copy="${encodeURIComponent(text.replace(/<[^>]+>/g, ""))}">Copy</button></div>`;

export function renderLabs(focus) {
  root().innerHTML = `
    <div class="page-head">
      <p class="kicker">Labs · real tables, in PySpark</p>
      <h1 class="h1-sm">Now build the tables <span class="hi">for real.</span></h1>
      <p class="lede">Five short labs, one per chapter. Each writes real Delta, Iceberg, or Hudi tables on your disk with delta-spark, pyiceberg, and Hudi on Spark. Fill in the TODOs, run the check, and paste the code it prints to unlock the lab here. ${progress.labs.length} of ${labs.length} unlocked.</p>
    </div>
    <section class="scene setup">
      <div class="scene-head"><span class="tag">Get set up</span><h2>Pick where to run Spark.</h2></div>
      <div class="setup-paths">
        <div class="setup-path main">
          <span class="pill ok">Easiest · nothing to install</span>
          <h3>Start in one click</h3>
          <p>Opens the labs in VS Code in your browser, with Java, PySpark, delta-spark, pyiceberg, and the Hudi bundle ready. Needs a free GitHub account; personal accounts get a free monthly allowance that covers these labs many times over.</p>
          <a class="btn" href="${CODESPACES}" target="_blank" rel="noopener">Open in GitHub Codespaces</a>
          <p class="hint-text small">First start takes 3 to 5 minutes. When the terminal says "The lake is ready", start with <code>lab0_first_table.py</code>.</p>
        </div>
        <div class="setup-path">
          <span class="pill">On your laptop · needs Java 17+ and Python 3.10+</span>
          <h3>One command</h3>
          <p>Install <a href="https://adoptium.net/" target="_blank" rel="noopener">Java 17 or newer</a> and <a href="https://www.python.org/downloads/" target="_blank" rel="noopener">Python 3.10 to 3.13</a>, then run this in an empty folder on macOS or Linux. It downloads the labs, installs PySpark and the table libraries, fetches the Delta and Hudi jars once, and checks that Spark starts.</p>
          ${code(`curl -fsSL ${RAW}/setup.sh | bash`)}
          <p class="hint-text small">On Windows, run it inside WSL or use Codespaces: Spark on plain Windows needs extra Hadoop binaries to write local files.</p>
        </div>
      </div>
      <details class="manual">
        <summary>Set it up by hand instead</summary>
        <ol class="setup-steps">
          <li><strong>Get the labs</strong> (no Git needed):${code("npx degit mani-bellan/concept-playgrounds/table-formats/labs table-labs\ncd table-labs")}<span class="hint-text small">Or download the repository from <a href="${REPO}" target="_blank" rel="noopener">GitHub</a> and open <code>table-formats/labs</code>.</span></li>
          <li><strong>Check Java</strong> (17 or newer):${code("java -version")}</li>
          <li><strong>Install the Python packages</strong>:${code("python3 -m venv .venv\nsource .venv/bin/activate\npip install -r requirements.txt")}</li>
        </ol>
      </details>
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
    <p class="hint-text small">Stuck? Each lab has a worked answer in <code>solutions/</code>, and <code>python check.py N --solution</code> checks it. Every lab writes under <code>lake/</code>; delete that folder to start fresh.</p>`;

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

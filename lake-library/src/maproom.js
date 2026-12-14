// The Map room: Apache Polaris and Unity Catalog side by side, then where each fits.
import { catalogs as C, rooms } from "./data.js";
import { state, t, real, setSlip, esc } from "./ui.js";

export function renderMap(root) {
  const [p, u] = C.people;
  root.innerHTML = `
    <p class="plain lead">${esc(rooms.map.plain)}</p>
    <p class="say intro">${esc(t(C.intro))}</p>
    <div class="refs">
      <table class="compare">
        <thead><tr><th></th>
          <th scope="col"><span class="seal">${p.name}</span><small>${esc(t(p.nick))}</small></th>
          <th scope="col"><span class="seal">${u.name}</span><small>${esc(t(u.nick))}</small></th>
        </tr></thead>
        <tbody>
          ${C.rows.map((r) => `<tr><th scope="row">${esc(t(r.label))}</th><td data-h="${p.name}">${esc(t(r.polaris))}</td><td data-h="${u.name}">${esc(t(r.unity))}</td></tr>`).join("")}
        </tbody>
      </table>
    </div>

    <h3 class="h">${real() ? "Where each one fits" : "Which librarian should you hire?"}</h3>
    <ul class="fit">${C.fit.map(([when, who]) => `<li><span>${esc(when)}</span><b>${who}</b></li>`).join("")}</ul>

    <h3 class="h">${real() ? "Same Spark, two catalogs" : "Same patron, two librarians"}</h3>
    <p class="say">${esc(C.config.note)}</p>
    <button class="link" id="cfgbtn" aria-expanded="${state.slip}">${state.slip ? "Hide the real config" : "Show the real config"}</button>
    <div class="cfg" ${state.slip ? "" : "hidden"}>
      <pre class="code"><span class="c"># Polaris</span>\n${[...C.config.shared, ...C.config.polaris].map(esc).join("\n")}</pre>
      <pre class="code"><span class="c"># Unity Catalog (OSS)</span>\n${[...C.config.shared, ...C.config.unity].map(esc).join("\n")}</pre>
    </div>

    <h3 class="h">${real() ? "Other catalogs you’ll meet" : "Other librarians in town"}</h3>
    <ul class="others">${C.others.map(([n, d]) => `<li><b>${n}</b> ${esc(d)}</li>`).join("")}</ul>

    <p class="sources">Checked against each project’s documentation, ${C.asOf}: ${C.sources.map(([n, url]) => `<a href="${url}" target="_blank" rel="noopener">${n}</a>`).join(", ")}.</p>`;
  root.querySelector("#cfgbtn").addEventListener("click", () => { setSlip(!state.slip); renderMap(root); root.querySelector("#cfgbtn").focus(); });
}

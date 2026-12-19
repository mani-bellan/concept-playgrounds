const site = create(receipt);
const { chapters, incidents, simulator, game, labs } = site;
const main = document.querySelector("main");
const esc = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const pages = {
  home: "Home",
  course: "Course",
  sandbox: "Sandbox",
  incidents: "Incidents",
  game: "Play",
  labs: "Labs",
};
const sections = { course: chapters, incidents, labs };
const key = `datatown:${site.name}`;
const progress = { done: [], best: 0 };
try {
  Object.assign(progress, JSON.parse(localStorage.getItem(key)));
} catch {
  /* Session only. */
}
const completed = (id) => progress.done.includes(id);
const total = chapters.length + incidents.length + labs.length + 2;
const nextChapter = () =>
  Math.max(
    0,
    chapters.findIndex((_, i) => !completed(`course/${i + 1}`)),
  ) + 1;
const ticket = `<div class="ticket"><b>${receipt.id}</b> · ${esc(receipt.customer)} · ${esc(receipt.city)} · ₹${receipt.amount} · ${esc(receipt.status)}</div>`;
const link = (href, label) =>
  `<a class="primary" href="#${href}">${esc(label)} →</a>`;
const code = (value) => `<pre tabindex="0"><code>${esc(value)}</code></pre>`;
const badge = () => `${progress.done.length} / ${total}`;
function save(id) {
  if (id && !completed(id)) progress.done.push(id);
  document.querySelector("#badge").textContent = badge();
  try {
    localStorage.setItem(key, JSON.stringify(progress));
  } catch {
    /* Session only. */
  }
}

function home() {
  const chapter = nextChapter();
  main.innerHTML = `<section class="hero"><div><small>QuickBite · ${stopName}</small>
    <h1>${esc(site.title)}</h1><p>${esc(site.intro)}</p>
    <div class="actions">${link("sandbox", "Try the simulator")}${link(`course/${chapter}`, chapter === 1 ? "Start course" : "Resume course")}</div></div>
    <figure><img src="building.webp" alt="${stopName}"><figcaption>${esc(site.name)}</figcaption></figure></section>
    ${ticket}<div class="head"><h2>Choose a challenge</h2><a href="#progress">My progress →</a></div>
    <div class="grid">${[
      ["incidents", `${incidents.length} incidents`, incidents[0].title],
      ["game", `${game.rounds.length} rounds`, game.title],
      ["labs", `${labs.length} Python labs`, labs[0].title],
    ]
      .map(
        ([page, tag, text]) =>
          `<a class="card" href="#${page}"><small>${tag} ↗</small><h3>${esc(text)}</h3></a>`,
      )
      .join("")}</div>`;
}

function listing(page) {
  return `<div class="list">${sections[page]
    .map(({ title }, i) => {
      const id = `${page}/${i + 1}`;
      return `<a class="head card" href="#${id}"><b class="number">${i + 1}</b><strong>${esc(title)}</strong><span>${completed(id) ? "✓ Done" : "→"}</span></a>`;
    })
    .join("")}</div>`;
}

function questions(target, items, finish) {
  const solved = new Set();
  target.innerHTML = items
    .map(
      ({ q, options }, i) =>
        `<fieldset><legend>${esc(q)}</legend>${options.map((option, j) => `<button data-answer="${j}">${esc(option)}</button>`).join("")}<div role="status"></div></fieldset>`,
    )
    .join("");
  target.querySelectorAll("fieldset").forEach((group, i) => {
    group.onclick = (e) => {
      const button = e.target.closest("button");
      if (!button) return;
      const correct = Number(button.dataset.answer) === items[i].answer;
      button.className = correct ? "correct" : "wrong";
      button.disabled = true;
      group.querySelector("[role=status]").textContent =
        (correct ? "Correct. " : "Try again. ") + items[i].why;
      if (!correct) return;
      group.querySelectorAll("button").forEach((b) => (b.disabled = true));
      solved.add(i);
      if (solved.size === items.length) finish();
    };
  });
}

function lesson(page, n) {
  const item = sections[page][n - 1];
  if (!item) {
    main.innerHTML = `<article><small>${esc(site.name)}</small><h1>${pages[page]}</h1>${listing(page)}</article>`;
    return;
  }
  let body,
    checks,
    resolution = "";
  if (page === "course") {
    body = `<p class="lead">${esc(item.lesson)}</p><div class="card"><small>Everyday example</small><p>${esc(item.everyday)}</p><small>At QuickBite</small><p>${esc(item.example)}</p></div>${code(item.code)}<a href="${esc(item.source[1])}" target="_blank" rel="noopener">${esc(item.source[0])} ↗</a>`;
    checks = item.quiz;
  } else if (page === "incidents") {
    body = `<p class="lead">${esc(item.story)}</p><section class="card"><small>Evidence</small><ul>${item.evidence.map((text) => `<li>${esc(text)}</li>`).join("")}</ul></section>`;
    checks = [item];
    resolution = `<h3>Case closed</h3><p class="correct">${esc(item.fix)}</p>`;
  } else {
    const filename = `lab-${n}.py`;
    body = `<p class="lead">${esc(item.task)}</p><details><summary>Need a hint?</summary><p>${esc(item.hint)}</p></details>
      <h2>Run it locally</h2><p>Download the example and run <code>python3 ${filename}</code> in its folder. No extra packages needed.</p>
      <a class="primary" href="data:text/plain;charset=utf-8,${encodeURIComponent(item.code)}" download="${filename}">Download ${filename} ↓</a>
      <details><summary>Inspect solution</summary>${code(item.code)}</details><details><summary>Expected result</summary>${code(item.expected)}</details>`;
    checks = [item.check];
  }
  const next = n < sections[page].length ? `${page}/${n + 1}` : "sandbox";
  main.innerHTML = `<article><div class="head"><a href="#${page}">← ${pages[page]}</a><small>${n} / ${sections[page].length}</small></div><h1>${esc(item.title)}</h1>${body}<h2>${page === "incidents" ? "Make the call" : "Check your understanding"}</h2><div id="checks"></div><div id="result" role="status"></div><div class="actions">${link(next, next === "sandbox" ? "Try the simulator" : "Next")}${link(page, "All " + pages[page].toLowerCase())}</div></article>`;
  questions(main.querySelector("#checks"), checks, () => {
    save(`${page}/${n}`);
    main.querySelector("#result").innerHTML =
      resolution || '<p class="correct">✓ Complete</p>';
  });
}

let timer;
const inputs = simulator.controls.map(() => 0);
function sandbox() {
  const $ = (selector) => main.querySelector(selector);
  main.innerHTML = `<div class="head"><small>Sandbox · ${stopName}</small><button id="reset">Reset</button></div><h1>${esc(simulator.title)}</h1>${ticket}
    <div class="split"><section class="card controls"><small>Mission</small><h3>${esc(simulator.goal)}</h3>
    ${simulator.controls.map(([label, ...opts], i) => `<fieldset><legend>${esc(label)}</legend>${opts.map((o, j) => `<button data-i="${i}" data-j="${j}">${esc(o)}</button>`).join("")}</fieldset>`).join("")}</section>
    <section class="results"><div id="output"></div><div class="card"><div class="head"><small id="count"></small><div class="actions"><button id="prev" aria-label="Previous step">←</button><button id="run">Play</button><button id="next" aria-label="Next step">→</button></div></div><div id="rail"></div><div id="trace" aria-live="polite"></div></div><details><summary>Inspect code</summary><div id="source"></div></details></section></div>`;
  let steps, index;
  function pause() {
    clearInterval(timer);
    timer = null;
    $("#run").textContent = "Play";
  }
  function show(i) {
    index = i;
    $("#count").textContent = `Step ${i + 1} / ${steps.length}`;
    $("#prev").disabled = i === 0;
    $("#next").disabled = i === steps.length - 1;
    if ($("#next").disabled) {
      pause();
      $("#run").textContent = "Replay";
    }
    const [label, detail] = steps[i];
    $("#rail")
      .querySelectorAll("button")
      .forEach((b, j) => b.setAttribute("aria-pressed", j === i));
    $("#trace").innerHTML = `<h3>${esc(label)}</h3><p>${esc(detail)}</p>`;
  }
  function update() {
    pause();
    main
      .querySelectorAll("[data-i]")
      .forEach((b) =>
        b.setAttribute(
          "aria-pressed",
          inputs[b.dataset.i] === Number(b.dataset.j),
        ),
      );
    const result = simulator.run(inputs);
    steps = result.steps;
    $("#rail").innerHTML = steps
      .map(([text], j) => `<button data-step="${j}">${esc(text)}</button>`)
      .join("");
    if (result.ok) save("sandbox");
    $("#output").innerHTML =
      `<div class="stats">${result.stats.map(([k, v]) => `<div><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join("")}</div>
      <div class="table"><table><thead><tr>${result.headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${result.rows.map((row, i) => `<tr style="--bar:${100 * (result.bars?.[i] ?? 0)}%">${row.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
      <p role="status" class="${result.ok ? "correct" : "hint"}">${result.ok ? "✓ Mission complete. " : ""}${esc(result.feedback)}</p>`;
    $("#source").innerHTML = code(result.code);
    show(0);
  }
  $(".controls").onclick = (e) => {
    const b = e.target.closest("[data-i]");
    if (!b) return;
    inputs[b.dataset.i] = Number(b.dataset.j);
    update();
  };
  $("#rail").onclick = (e) => {
    if (e.target.matches("button")) {
      pause();
      show(Number(e.target.dataset.step));
    }
  };
  $("#prev").onclick = () => {
    pause();
    show(index - 1);
  };
  $("#next").onclick = () => {
    pause();
    show(index + 1);
  };
  $("#run").onclick = () => {
    if (timer) return pause();
    if (index === steps.length - 1) show(0);
    $("#run").textContent = "Pause";
    timer = setInterval(() => show(index + 1), 3500);
  };
  $("#reset").onclick = () => {
    inputs.fill(0);
    update();
  };
  update();
}

function play() {
  const rounds = game.rounds.slice();
  let i = 0,
    points = 0,
    streak = 0;
  function round() {
    const item = rounds[i];
    if (!item) {
      progress.best = Math.max(progress.best, points);
      save(points === rounds.length ? "game" : null);
      main.innerHTML = `<article><small>${esc(game.title)}</small><h1>${points} / ${rounds.length} correct</h1><p>Best: ${progress.best} · ${points === rounds.length ? "Perfect run!" : "Get every call right to complete the game."}</p><div class="actions"><button class="primary">Play again</button><a href="#course">Review course →</a></div></article>`;
      main.querySelector("button").onclick = play;
      return;
    }
    main.innerHTML = `<article><small>Round ${i + 1} / ${rounds.length} · ${points} correct · Streak ${streak}</small><h1>${esc(game.title)}</h1><p>${esc(game.rules)}</p><div class="card"><h3>${esc(item.q)}</h3>${item.options.map((v, j) => `<button data-choice="${j}">${esc(v)}</button>`).join("")}<div id="verdict" role="status"></div></div></article>`;
    main.querySelectorAll("[data-choice]").forEach(
      (b, j) =>
        (b.onclick = () => {
          const correct = j === item.answer;
          if (correct) points++;
          streak = correct ? streak + 1 : 0;
          main.querySelectorAll("[data-choice]").forEach((choice, k) => {
            choice.disabled = true;
            if (k === item.answer) choice.className = "correct";
            else if (j === k) choice.className = "wrong";
          });
          const verdict = main.querySelector("#verdict");
          verdict.innerHTML = `<p><strong>${correct ? "Correct!" : "Missed it."}</strong> ${esc(item.why)}</p><button class="primary">${i === rounds.length - 1 ? "See score" : "Next round"} →</button>`;
          verdict.querySelector("button").onclick = () => {
            i++;
            round();
          };
        }),
    );
  }
  round();
}

function route() {
  clearInterval(timer);
  timer = null;
  const [page = "home", id] = (location.hash.slice(1) || "home").split("/");
  document.querySelector("header").innerHTML =
    `<a class="brand" href="#home"><img src="building.webp" alt="">${esc(site.name)}</a><nav>${Object.entries(
      pages,
    )
      .map(
        ([k, v]) =>
          `<a href="#${k}" ${page === k ? 'aria-current="page"' : ""}>${v}</a>`,
      )
      .join(
        "",
      )}</nav><a href="#progress" id="badge" aria-label="My progress">${badge()}</a>`;
  if (Object.hasOwn(sections, page)) lesson(page, Number(id));
  else if (page === "sandbox") sandbox();
  else if (page === "game") play();
  else if (page === "progress")
    main.innerHTML = `<article><small>${esc(site.name)}</small><h1>${badge()} complete</h1><p>Saved in this browser. Finish each check, solve the sandbox mission and play a perfect game.</p><div class="actions">${link("sandbox", completed("sandbox") ? "✓ Sandbox" : "Sandbox")}${link("game", `Best run: ${progress.best}/${game.rounds.length}`)}</div>${Object.keys(
      sections,
    )
      .map((k) => `<h2>${pages[k]}</h2>${listing(k)}`)
      .join("")}</article>`;
  else home();
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
addEventListener("hashchange", route);
route();

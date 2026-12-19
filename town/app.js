import { stops, order, connectedLabs } from "./stops.js";
import { labs, lab } from "./labs.js";
import { mount } from "./ops.js";
import { sim, liveView, freeze } from "./live.js";

Object.assign(labs, connectedLabs);
const $ = (selector) => document.querySelector(selector);
const main = $("main");
const icons = {
  map: "M3 5l6-3 6 3 6-3v17l-6 3-6-3-6 3zM9 2v17m6-14v17",
  sandbox: "M8 3h8m-6 0v6L3 20q0 1 2 1h14q2 0 2-1L14 9V3M7 14h10",
  incidents: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0zm-2 5 6 6",
  company: "M3 8h18v13H3zM8 8V4h8v4M3 13h18m-10 0v2h2v-2",
  passport:
    "M4 3h16v18H4zM16 10a4 4 0 1 1-8 0 4 4 0 1 1 8 0M8 17h8M12 6q-3 4 0 8 3-4 0-8M8 10h8",
};
const icon = (id) =>
  `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${icons[id]}"/></svg>`;
const pages = {
  map: "Digital Twin",
  sandbox: "Sandbox",
  incidents: "Incidents",
  company: "Run QuickBite",
};
const badges = {
  missing: "Find ₹50,000",
  duplicate: "Stop duplicates",
  schema: "Repair the schema",
  company: "Win the week",
};
const cities = ["Chennai", "Bengaluru", "Mumbai"];
const statuses = ["Delivered", "Refunded", "Cancelled"];
const state = { done: [], engineering: false, city: 0, status: 0, amount: 500 };
try {
  Object.assign(state, JSON.parse(localStorage.getItem("town-v1")));
} catch {
  /* Private browsing */
}
const current = () => ({
  ...order,
  city: cities[state.city],
  status: statuses[state.status],
  amount: state.amount,
});
const done = (id) => state.done.includes(id);
const title = (stop) => (state.engineering ? stop.tech : stop.name);
const stamps = () => stops.filter((s) => done(s.id)).length;
function save() {
  try {
    localStorage.setItem("town-v1", JSON.stringify(state));
  } catch {
    /* Session only */
  }
}
function passportLink() {
  $(".passport").innerHTML =
    `${icon("passport")} Passport <b>${state.done.length}/16</b>`;
}
function award(id) {
  if (!done(id)) state.done.push(id);
  save();
  passportLink();
}
const locationStyle = (s) => `--x:${s.x};--y:${s.y}`;
const portrait = (s) =>
  `<div class="portrait" style="${locationStyle(s)}"></div>`;
const ticket =
  () => `<a class="ticket" href="#sandbox"><div class="line"><strong>QuickBite</strong><code>${order.id}</code></div>
  <div class="line"><span>1 × Margherita</span><strong>₹${current().amount}</strong></div>
  <div class="line"><span>Priya · ${current().city}</span><b>${current().status}</b></div></a>`;
let view = "City";
function map() {
  const next = stops.find((s) => !done(s.id));
  main.innerHTML = `<div class="home"><aside>
    <div class="switch"><button aria-pressed="${!state.engineering}">Story</button><button aria-pressed="${state.engineering}">Engineering</button></div>
    <h1>Follow the<br><em>pizza order.</em></h1>
    <p id="hint"></p>
    ${ticket()}
    <div class="line progress"><strong>Journey progress</strong><b>${stamps()} / 12</b></div>
    <div class="meter">${stops.map((s) => `<i class="${done(s.id) ? "filled" : ""}"></i>`).join("")}</div>
    <a class="action" href="#${next?.id || "passport"}">${!next ? "View passport" : stamps() ? "Continue journey" : "Start journey"} <span>→</span></a>
    <button id="tour">▶ Watch the order travel</button>
  </aside><div class="district"><div id="live"></div><section class="town" aria-label="Explore DataTown">${stops.map((s) => `<a class="building ${s === next ? "next" : ""} ${done(s.id) ? "complete" : ""}" style="${locationStyle(s)}" href="#${s.id}"><span><b>${done(s.id) ? "✓" : s.index + 1}</b>${title(s)}</span></a>`).join("")}</section></div></div>`;
  $("#live").insertAdjacentHTML(
    "beforebegin",
    `<div class="lenses" role="group" aria-label="Digital Twin views">${["City", "Architecture", "Operations"].map((name, i) => `<button>${icon(["map", "sandbox", "company"][i])}${name}</button>`).join("")}</div>`,
  );
  $(".town").insertAdjacentHTML(
    "afterend",
    '<section id="diagram" aria-label="Pipeline architecture"></section><section id="monitor" aria-label="Live operations"></section>',
  );
  const draw = liveView($("#live"), title);
  function select(name) {
    view = name;
    for (const button of document.querySelectorAll(".lenses button")) {
      button.setAttribute("aria-pressed", button.textContent === view);
      button.onclick = () => select(button.textContent);
    }
    $(".town").hidden = view !== "City";
    $("#diagram").hidden = view !== "Architecture";
    $("#monitor").hidden = view !== "Operations";
    $("#hint").textContent = {
      City: state.engineering
        ? "Trace a transaction from checkout to an AI answer. Inspect the code at each stop."
        : "Where does your data go when you order a pizza? Follow Priya’s order through 12 stops in DataTown.",
      Architecture:
        "Follow the arrows from checkout to AI. Stop Spark to see where updates pile up. Select a stage to explore it.",
      Operations:
        "Compare checkout sales with what the Courthouse reports. Stop Spark, watch the gap grow, then repair it.",
    }[view];
    draw();
  }
  select(view);
  $("#tour").onclick = () => {
    select("City");
    $(".lenses").hidden = true;
    tour();
  };
  document.querySelectorAll(".switch button").forEach(
    (button, i) =>
      (button.onclick = () => {
        state.engineering = !!i;
        save();
        map();
        document
          .querySelectorAll(".switch button")
          [i].focus({ preventScroll: true });
      }),
  );
}

function tour() {
  freeze();
  $("#live").hidden = true;
  $(".town").classList.add("guided");
  const { id, city, status, amount } = current();
  const story = [
    `Priya orders a ₹${amount} pizza in ${city}. The shop saves ${id} and its receipt together.`,
    `The database records a change from Placed to ${status}. The studio captures that change.`,
    `Kafka stores the update under key ${id}. Each team reads it at its own pace.`,
    `Spark groups the updates by order ID so it can find the latest status: ${status}.`,
    `A new snapshot points to the file containing ${id}. The old file is still available for yesterday’s report.`,
    `The catalog helps analysts find the latest orders table. The pizza order itself stays in the warehouse.`,
    `The sales table records one ₹${amount} order. A city lookup connects it to ${city}.`,
    `The scheduler waits for the sales table to finish before running the checks.`,
    `The detective checks that ${id} appears exactly once and today's data arrived on time.`,
    `${status} orders contribute ₹${status === "Delivered" ? amount : 0} each to net sales under Finance’s rule.`,
    `Priya placed ${id}. Pizza Palace sold it. These two facts tell us Priya ordered from Pizza Palace.`,
    `“What did Priya order?” The robot retrieves receipt ${id} and answers: a ₹${amount} Margherita.`,
  ];
  let i = 0;
  const aside = $(".home aside");
  aside.className = "tour";
  aside.innerHTML = `<button id="exit">← End tour</button><div id="scene"></div><div class="tools"><button id="prev" aria-label="Previous stop">←</button><button id="pause">Pause</button><button id="next" aria-label="Next stop">→</button></div>`;
  const marker = document.createElement("i");
  marker.className = "marker";
  $(".town").append(marker);
  function show() {
    const s = stops[i];
    marker.style.cssText = locationStyle(s);
    document
      .querySelectorAll(".building")
      .forEach((a, j) => a.classList.toggle("next", j === i));
    $("#scene").innerHTML =
      `${portrait(s)}<div class="eyebrow">${id} · ${i + 1} / 12</div><h2>${title(s)}</h2><p>${story[i]}</p><a class="action" href="#${s.id}">Try ${s.tech} →</a>`;
    $("#prev").disabled = !i;
    $("#next").disabled = i === stops.length - 1;
    if ($("#next").disabled) pause();
  }
  function pause() {
    clearInterval(timer);
    timer = null;
    $("#pause").textContent = i === stops.length - 1 ? "Replay" : "Play";
  }
  function play() {
    if (i === stops.length - 1) i = 0;
    show();
    $("#pause").textContent = "Pause";
    timer = setInterval(() => {
      i++;
      show();
    }, 6000);
  }
  $("#pause").onclick = () => (timer ? pause() : play());
  $("#next").onclick = () => {
    i++;
    pause();
    show();
  };
  $("#prev").onclick = () => {
    i--;
    pause();
    show();
  };
  $("#exit").onclick = () => {
    pause();
    map();
    $("#tour").focus();
  };
  play();
  $("#pause").focus({ preventScroll: true });
}

function stopPage(s) {
  const seen = sim.snapshot()[s.index].first;
  main.innerHTML = `<div class="lesson"><aside><a href="#map">← Town map</a>${portrait(s)}<div class="eyebrow">Stop ${s.index + 1} of 12 · ${state.engineering ? s.name : s.tech}</div><h1>${title(s)}</h1><p>${s.intro}</p>${ticket()}
    <small class="receipt-note">Practice with checkout v${sim.order.version}. ${seen === sim.order ? "This stop has caught up." : seen ? `The live stop still has v${seen.version}.` : "The live order hasn’t reached this stop yet."}</small>
    <a class="extra" href="#play/${s.id}">Open full playground ↗</a></aside>
    <section class="card"><div id="exercise"></div><div class="line finish"></div></section></div>`;
  function footer() {
    const next = stops[s.index + 1] || stops.find((t) => !done(t.id));
    $(".finish").innerHTML =
      `<strong>${done(s.id) ? "✓ Stamp earned" : "Solve to earn a stamp"}</strong><a class="${done(s.id) ? "action" : "extra"}" href="#${next?.id || "passport"}">${next ? title(next) : "Passport"} →</a>`;
  }
  footer();
  lab($("#exercise"), s.id, sim.order, () => {
    award(s.id);
    footer();
  });
  if (state.engineering) $(".lab details").open = true;
}
function passport() {
  main.innerHTML = `<div class="page"><div class="eyebrow">QuickBite · Learning passport</div><h1>${state.done.length} of 16 stamps</h1><p>Complete each experiment, solve three cases and run QuickBite for a week. Progress stays in this browser.</p>
    <div class="collection">${stops.map((s) => `<a href="#${s.id}">${portrait(s)}<div>${s.name}<small>${s.tech}</small></div><b>${done(s.id) ? "✓" : s.index + 1}</b></a>`).join("")}</div>
    <h2>Field challenges</h2><div class="collection">${Object.entries(badges)
      .map(
        ([id, text]) =>
          `<a href="#${id === "company" ? "company" : "incidents"}">${text}<b>${done(id) ? "✓" : "→"}</b></a>`,
      )
      .join("")}</div></div>`;
}

let timer;
sim.submit(current(), 1);
function sandbox() {
  main.innerHTML = `<div class="page"><div class="eyebrow">Order sandbox</div><h1>Run the pipeline</h1>
    <p>Send an update to Priya’s order or create 10,000 matching orders (QB-1042 to QB-11041). Each tick moves one batch per service. Watch what happens if Spark stops.</p>
    <form class="card line">${[
      ["city", cities],
      ["amount", [250, 500, 750]],
      ["status", statuses],
    ]
      .map(
        ([key, list]) =>
          `<label>${key}<select name="${key}">${list.map((v, i) => `<option value="${key === "amount" ? v : i}" ${current()[key] === v ? "selected" : ""}>${key === "amount" ? "₹" : ""}${v}</option>`).join("")}</select></label>`,
      )
      .join("")}
    <button class="action" value="1">Send QB-1042</button><button class="extra" value="10000">Send 10,000</button></form>
    <div id="live"></div><div id="flow"></div>
    <p>Send changes to use them across the <a href="#map">town map ↗</a>. Each stage shows the latest version it has seen for QB-1042. Revenue counts delivered orders once per ID. Try replaying a batch to check for double counting.</p></div>`;
  const draw = liveView($("#live"), title, true);
  $("form.card").onsubmit = (e) => {
    e.preventDefault();
    for (const [key, value] of new FormData(e.target))
      state[key] = Number(value);
    save();
    sim.submit(current(), Number(e.submitter.value));
    draw();
  };
}
function route() {
  freeze();
  clearInterval(timer);
  timer = null;
  const [page, id] = location.hash.slice(1).split("/");
  const s = stops.find((s) => s.id === (page === "play" ? id : page));
  $("nav").innerHTML = Object.entries(pages)
    .map(
      ([key, label]) =>
        `<a href="#${key}" ${key === (page || "map") ? 'aria-current="page"' : ""}>${icon(key)}${label}</a>`,
    )
    .join("");
  passportLink();
  document.title = `${s ? title(s) : page === "passport" ? "Passport" : pages[page] || pages.map} · DataTown`;
  main.replaceChildren();
  if (page === "play" && s) {
    const receipt = sim.order;
    const next = stops[s.index + 1];
    main.innerHTML = `<div class="frame"><div class="crumb"><a href="#${s.id}">← ${title(s)}</a><span>${receipt.id} · ${receipt.city} · ₹${receipt.amount} · ${receipt.status}</span><a href="#${next?.id ?? "passport"}">${next ? `Next: ${title(next)}` : "Passport"} →</a></div></div>`;
    const frame = document.createElement("iframe");
    frame.title = `${s.tech} playground`;
    frame.townOrder = Object.freeze({ ...receipt });
    frame.src = s.url;
    $(".frame").append(frame);
  } else if (s) stopPage(s);
  else if (page === "passport") passport();
  else if (page === "sandbox") sandbox();
  else if (page === "company" || page === "incidents") mount(main, page, award);
  else map();
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
addEventListener("hashchange", route);
route();

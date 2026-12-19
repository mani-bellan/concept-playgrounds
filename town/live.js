import { pipeline } from "./pipeline.js";

export const sim = pipeline();
const money = (n) => `₹${n.toLocaleString("en-IN")}`;
const history = [];
let playing = !matchMedia("(prefers-reduced-motion: reduce)").matches;
let failed = "",
  speed = 1,
  traffic = true,
  clock,
  observer;

export function freeze() {
  clearInterval(clock);
  observer?.disconnect();
  document.querySelector(".town")?.classList.add("still");
}

export function liveView(root, title, sandbox = false) {
  freeze();
  const town = document.querySelector(".town");
  const buildings = [...document.querySelectorAll(".building")];
  const $ = (selector) => root.querySelector(selector);
  root.innerHTML = `<section class="console" aria-label="Town controls">
    <div class="readings"><div><small>Town time</small><b id="time"></b></div><div><small>Orders</small><b id="orders"></b></div><div><small>Net sales</small><b id="sales"></b></div><div><small>Run cost</small><b id="cost"></b></div></div>
    <div class="transport"><button id="play"></button><button id="step" aria-label="Advance one tick" title="Advance one tick">▸│</button><button id="speed" title="Change simulation speed"></button><button id="help" aria-label="How the simulation works">?</button></div>
    </section><div class="dispatch"><button id="packet"></button><button id="fault"></button></div>
    <dialog class="inspector"><form method="dialog"><button aria-label="Close">×</button></form><article></article></dialog>`;
  const dialog = $("dialog");
  const packets = buildings.map((building) => {
    const button = document.createElement("button");
    button.className = "parcel";
    button.innerHTML =
      '<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="#ffbd47" d="M3 9 16 2l13 7v15l-13 6L3 24z"/><path fill="#ffe8a3" d="M3 9 16 2l13 7-13 7z"/><path fill="#ec8747" d="M16 16l13-7v15l-13 6z"/><path fill="none" d="M10 6l13 7v5"/></svg>';
    building.after(button);
    return button;
  });
  if (town) {
    observer = new ResizeObserver(position);
    town.insertAdjacentHTML(
      "beforeend",
      `<div class="traffic" aria-hidden="true"><i class="van"></i><i class="van second"></i><i class="steam"></i></div>`,
    );
  }
  function inspect(content) {
    freeze();
    $("article").innerHTML = content;
    dialog.showModal();
  }
  dialog.onclose = () => {
    if (root.isConnected) start();
  };
  $("#help").onclick = () =>
    inspect(`<div class="eyebrow">Simulation guide</div><h2>Follow a parcel</h2>
    <p>Each parcel represents a batch of order updates. Select one to inspect its contents. The orange parcel follows Priya, mint parcels follow other customers.</p>
    <p>Each tick moves one batch per working stop and advances 15 town minutes. Other orders arrive hourly, twice as often at lunch and dinner. Turn them off in the sandbox.</p>
    <p>Orders count unique checkouts. Net sales come from the Courthouse, nine steps later. Delivered orders count once. Processing costs ₹1 per stop for one update or ₹10 for a bulk batch, even on replay.</p>
    <p>Stop Spark to build a queue, then repair it. At midnight the Clock Tower compares reported sales against checkout. The clock waits while you explore a lesson or inspect a parcel.</p>${sandbox ? "" : '<a href="#sandbox">Open sandbox →</a>'}`);
  function showBatch(row) {
    const b = row.incoming || row.batch;
    inspect(`<div class="eyebrow">${row.incoming ? "Heading to" : "Last seen at"} ${title(row)}</div><h2>${b.id} · v${b.version}</h2>
      <p>${b.customer} · ${b.city}<br>${b.item} · ${money(b.amount)} · ${b.status}</p>
      <p>${b.replay ? "Replay of " : ""}${b.count.toLocaleString("en-IN")} ${b.count === 1 ? "order" : "orders"} in this batch. ${row.pending} queued at ${title(row)}.</p>
      <p>${row.intro}</p><a href="#${row.id}">Explore this stop with ${sim.order.id} →</a>`);
  }
  function draw() {
    const rows = sim.snapshot();
    const hour = Math.floor(sim.minutes / 60);
    const night = hour < 6 || hour >= 18;
    const spark = rows.find((r) => r.id === "spark");
    const metrics = rows.find((r) => r.id === "metrics");
    // A redraw or sandbox edit within one tick replaces that time sample.
    if (history.at(-1)?.time === sim.minutes) history.pop();
    history.push({
      time: sim.minutes,
      checkout: rows[0].revenue,
      reported: metrics.revenue,
    });
    if (history.length > 25) history.shift();
    $("#time").textContent =
      `${night ? "☾" : "☀"} ${String(hour).padStart(2, "0")}:${String(sim.minutes % 60).padStart(2, "0")}`;
    $("#orders").textContent = rows[0].count.toLocaleString("en-IN");
    $("#sales").textContent = money(metrics.revenue);
    $("#cost").textContent = money(sim.cost);
    if (sim.close && !$("#close"))
      $(".dispatch").insertAdjacentHTML("afterend", '<div id="close"></div>');
    if (sim.close)
      $("#close").textContent =
        `Midnight check · ${money(sim.close.revenue)} reported · ${sim.close.gap ? `${money(Math.abs(sim.close.gap))} ${sim.close.gap < 0 ? "above" : "below"} checkout` : "Matches checkout"}`;
    $("#play").textContent = playing ? "Ⅱ Pause" : "▶ Play";
    $("#speed").textContent = `${speed}×`;
    $("#fault").textContent = failed ? "Repair Spark" : "Stop Spark";
    $("#fault").classList.toggle("repair", !!failed);
    const active =
      rows.find((r) => r.incoming?.id === sim.order.id) ||
      rows.find((r) => r.incoming) ||
      rows.at(-1);
    const batch = active.incoming || active.batch;
    const label = failed
      ? `Spark offline · ${spark.pending} queued`
      : spark.pending > 1
        ? `Recovering · ${spark.pending} queued`
        : active.incoming
          ? `${batch.id} → ${title(active)}`
          : "All caught up";
    $("#packet").textContent = label + "  ↗";
    $("#packet").onclick = () => {
      if (failed && !spark.pending)
        return inspect(
          '<div class="eyebrow">Spark offline</div><h2>No batches waiting yet</h2><p>New orders can reach Kafka, but the factory cannot process them. Advance the clock or send a new batch from the sandbox.</p>',
        );
      showBatch(failed || spark.pending > 1 ? spark : active);
    };
    if (sandbox) {
      const flow = document.querySelector("#flow");
      if (!flow.children.length)
        flow.innerHTML = rows
          .map(
            (r) =>
              `<a href="#${r.id}" class="card"><div class="eyebrow">${r.index + 1} · ${title(r)}</div><div></div></a>`,
          )
          .join("");
      for (const r of rows) {
        const card = flow.children[r.index];
        card.classList.toggle("fault", failed === r.id);
        card.lastElementChild.innerHTML = `<h2>${r.count.toLocaleString("en-IN")} ${r.count === 1 ? "order" : "orders"}</h2>${money(r.revenue)} net<p>${r.first ? `v${r.first.version} · ${r.first.city}<br>${r.first.status} · ₹${r.first.amount}` : "Awaiting QB-1042"}</p><strong>${failed === r.id ? "Offline · " : ""}${r.pending} queued</strong>`;
      }
      $("#traffic").checked = traffic;
      return;
    }
    if (town.hidden) {
      const diagram = document.querySelector("#diagram");
      if (!diagram.hidden) {
        if (!diagram.children.length)
          diagram.innerHTML = rows
            .map(
              (r) =>
                `<a href="#${r.id}" style="--x:${r.x};--y:${r.y}"><small>${String(r.index + 1).padStart(2, "0")} / ${r.name}</small><strong>${r.tech}</strong><span></span><code></code></a>`,
            )
            .join("");
        for (const r of rows) {
          const node = diagram.children[r.index];
          const offline = failed === r.id;
          node.className = offline ? "down" : r.pending ? "receiving" : "";
          node.querySelector("span").textContent =
            `${offline ? "Offline · " : ""}${r.pending} queued`;
          node.querySelector("code").textContent = r.incoming
            ? `→ ${r.incoming.id}`
            : r.first
              ? `✓ ${r.first.id} v${r.first.version}`
              : "Waiting";
        }
      } else {
        const max = Math.max(
          1,
          ...history.flatMap((h) => [h.checkout, h.reported]),
        );
        const series = (key) =>
          history
            .map(
              (h, i) =>
                `${history.length === 1 ? 600 : (600 * i) / (history.length - 1)},${150 - (140 * h[key]) / max}`,
            )
            .join(" ");
        const gap = rows[0].revenue - metrics.revenue;
        const monitor = document.querySelector("#monitor");
        monitor.innerHTML = `<div class="totals"><div>Checkout<b>${money(rows[0].revenue)}</b></div><div>Reported<b>${money(metrics.revenue)}</b></div><div>Sales gap<b>${money(gap)}</b></div></div>
          <svg viewBox="0 0 604 162" role="img" aria-label="Sales from zero to ${money(max)} over the last ${history.length - 1} ticks">
          ${["checkout", "reported"].map((key) => `<polyline points="${series(key)}"/><circle cx="600" cy="${150 - (140 * history.at(-1)[key]) / max}" r="4"/>`).join("")}</svg>
          <div class="line"><small>${(history.length - 1) * 15} min ago</small><small>Now</small></div>
          <p>${gap ? `Reported sales are ${money(Math.abs(gap))} ${gap > 0 ? "below" : "above"} checkout.` : "Reported sales match checkout."} ${failed ? "Spark is offline. Earlier updates can still reach the Courthouse." : spark.pending > 1 ? "Spark is draining its queue, one batch per tick." : "Each update takes at least nine ticks to reach the Courthouse."}</p>
          <strong>Queued batches by stage</strong><div class="queues">${rows.map((r) => `<div class="${r.id === failed ? "down" : r.pending ? "receiving" : ""}">${title(r)} <b>${r.pending}</b></div>`).join("")}</div>`;
      }
      return;
    }
    town.classList.toggle("night", night);
    town.classList.toggle("outage", !!failed);
    town.classList.toggle("processing", !failed && !!spark.pending);
    town.classList.toggle("still", !playing);
    town.style.setProperty("--tick", `${1400 / speed}ms`);
    for (const row of rows) {
      const i = row.index,
        el = buildings[i],
        packet = packets[i];
      el.classList.toggle("offline", failed === row.id);
      el.classList.toggle("busy", !!row.incoming && failed !== row.id);
      el.dataset.queue = row.pending;
      if (row.id === "spark") {
        const backlog = failed ? row.pending : Math.max(0, row.pending - 1);
        let line = el.querySelector(".backlog");
        if (!line) {
          line = document.createElement("i");
          line.className = "backlog";
          el.append(line);
        }
        line.innerHTML = "<i></i>".repeat(Math.min(6, backlog));
      }
      packet.hidden = !row.incoming || failed === row.id;
      if (packet.hidden) continue;
      packet.setAttribute(
        "aria-label",
        `Inspect ${row.incoming.id} heading to ${title(row)}`,
      );
      packet.classList.toggle("priya", row.incoming.id === sim.order.id);
      packet.onclick = () => showBatch(row);
    }
    position();
  }
  function position() {
    for (const [i, packet] of packets.entries()) {
      if (packet.hidden) continue;
      const el = buildings[i];
      const from = buildings[i - 1];
      const dx = from.offsetLeft - el.offsetLeft,
        dy = from.offsetTop - el.offsetTop;
      packet.style.left = `${el.offsetLeft + el.offsetWidth * 0.5}px`;
      packet.style.top = `${el.offsetTop + el.offsetHeight * 0.38}px`;
      packet.style.setProperty("--dx", `${dx}px`);
      packet.style.setProperty("--dy", `${dy}px`);
    }
  }
  function tick() {
    sim.tick(failed, traffic);
    draw();
  }
  function start() {
    clearInterval(clock);
    draw();
    if (town) observer.observe(town);
    if (playing) clock = setInterval(tick, 1400 / speed);
  }
  $("#play").onclick = () => {
    playing = !playing;
    start();
  };
  $("#step").onclick = () => {
    playing = false;
    clearInterval(clock);
    tick();
  };
  $("#speed").onclick = () => {
    speed = speed === 4 ? 1 : speed * 2;
    start();
  };
  $("#fault").onclick = () => {
    failed = failed ? "" : "spark";
    draw();
  };
  if (sandbox) {
    $(".dispatch").insertAdjacentHTML(
      "beforeend",
      '<label><input id="traffic" type="checkbox"> Other customers</label><button id="replay">Replay last batch</button>',
    );
    $("#traffic").onchange = (e) => {
      traffic = e.target.checked;
    };
    $("#replay").onclick = () => {
      sim.replay();
      draw();
    };
  }
  start();
  return draw;
}

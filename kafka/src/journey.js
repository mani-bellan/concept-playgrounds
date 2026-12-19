// "Follow one message": a step-by-step view of one order going from the producer,
// through the partitioner, into a partition, out to a consumer, and its offset being committed.
import { crc32, partitionFor, rangeAssign } from "./kafka.js";
import { seg, esc, keyColor, reduced } from "./ui.js";

const CUSTOMERS = ["c-ana", "c-ravi", "c-mei", "c-omar", "c-lena", "c-joao"];
const DISHES = [["Masala dosa", 180], ["Paneer roll", 150], ["Veg biryani", 240], ["Chai and samosa", 90], ["Thali", 260]];
const PREFILL = [5, 7, 4, 6, 3, 5];
const SHOW = 5; // cells shown per lane before the new one
const n = (x) => x.toLocaleString("en-US");

const STEPS = ["Ready", "Produce", "Pick a partition", "Append to the log", "Deliver to a consumer", "Commit the offset"];

export function createJourney(el) {
  const townOrder = typeof window !== "undefined" && window.frameElement?.townOrder;
  const s = { partitions: 3, consumers: 2, keyMode: "order", custom: townOrder?.id ?? "o-1042", step: 0, guess: null, playing: false };
  let ends, committed, nextId, rr, msg, timer;

  const newTopic = () => {
    ends = PREFILL.slice(0, s.partitions);
    committed = [...ends];
    rr = 0;
  };
  const newMsg = () => {
    if (townOrder) {
      msg = { ...townOrder, dish: townOrder.item, spread: null };
      return;
    }
    const [dish, amount] = DISHES[nextId % DISHES.length];
    msg = { id: `o-${nextId}`, customer: CUSTOMERS[nextId % CUSTOMERS.length], dish, amount, spread: null };
  };
  nextId = 1042;
  newTopic();
  newMsg();

  const key = () => (s.keyMode === "order" ? msg.id : s.keyMode === "customer" ? msg.customer : s.keyMode === "custom" ? s.custom || null : null);
  // A null key has no fixed partition; the client picks one, so remember the pick for this message.
  const partition = () => {
    const k = key();
    if (k != null) return partitionFor(k, s.partitions);
    msg.spread ??= rr++ % s.partitions;
    return msg.spread;
  };
  const members = () => Array.from({ length: s.consumers }, (_, i) => `c${i + 1}`);

  function caption() {
    const k = key();
    const p = partition();
    const off = ends[p];
    const owner = Object.entries(rangeAssign(s.partitions, members())).find(([, ps]) => ps.includes(p))[0];
    const keyArg = k == null ? "None" : `"${k}"`;
    const value = townOrder ? JSON.stringify(townOrder) : `{"id": "${msg.id}", "customer": "${msg.customer}", "dish": "${msg.dish}", "amount": ${msg.amount}}`;
    switch (s.step) {
      case 0:
        return {
          text: `The orders service has ${townOrder ? "a DataTown snapshot" : "a new order"}, <b>${esc(msg.id)}</b>, to send to the <code>orders</code> topic. ${k == null ? "It has <b>no key</b>." : `Its key is <b class="num">${esc(k)}</b>.`} Press <b>Next</b> to follow it.`,
          code: `order = ${value}`,
        };
      case 1:
        return {
          text: `The producer sends the order as a message: a <b>key</b> and a <b>value</b> (the order as JSON). It goes into the client's buffer, which sends messages to the broker in small batches.${k == null ? "" : " Which partition will it go to? Guess below."}`,
          code: `producer.produce("orders", key=${keyArg}, value=json.dumps(order))`,
          guess: k != null,
        };
      case 2:
        return k == null
          ? { text: `With no key, the order doesn't decide the partition. The client picks one itself (it sticks to one partition for a short batch, then moves on), which spreads load but means two events for the same order can land in different partitions. This time: <b>partition ${p}</b>.`, code: `# no key: the client chooses the partition (here ${p})` }
          : {
              text: `The Python client hashes the key with CRC-32 and divides by the number of partitions. The remainder is the partition: <b>partition ${p}</b>. The same key always gives the same answer, so every event for ${esc(k)} goes to partition ${p}, in order.${s.guess != null ? (s.guess === p ? ' <span class="good-text">Your guess was right.</span>' : ` <span class="bad-text">You guessed ${s.guess}.</span>`) : ""}`,
              code: `zlib.crc32(b"${k}") % ${s.partitions}   # ${n(crc32(k))} % ${s.partitions} = ${p}`,
            };
      case 3:
        return {
          text: `The broker adds the message to the end of partition ${p}. It gets the next offset there: <b>offset ${off}</b>. It's now stored on disk, and stays until retention removes it, whether anyone reads it or not. Partition ${p}'s lag goes up by one.`,
          code: `# delivery report from the broker\nmsg.partition() == ${p}, msg.offset() == ${off}`,
        };
      case 4:
        return {
          text: `In group <code>kitchen-screen</code>, partition ${p} belongs to <b>${owner}</b>, so ${owner}'s next <code>poll()</code> returns this message. The consumer gets a copy; the message stays in the log for any other group.`,
          code: `msg = consumer.poll(1.0)        # running as ${owner}\nprint(msg.partition(), msg.offset(), msg.key())   # ${p} ${off} ${keyArg}${townOrder ? `\nprint(msg.value().decode())   # ${value}` : ""}`,
        };
      default:
        return {
          text: `After handling the order, ${owner} commits offset <b>${off + 1}</b>: the next one it wants from partition ${p}. If ${owner} restarts, it resumes there. Lag on partition ${p} is back to 0. ${townOrder ? `Press <b>Send again</b> to append another copy of ${esc(msg.id)}. The same key doesn't prevent duplicates.` : "Press <b>Send another</b> to follow the next order."}`,
          code: `consumer.commit(msg)   # saves offset ${off + 1} for partition ${p}`,
        };
    }
  }

  function stage() {
    const k = key();
    const p = partition();
    const assign = rangeAssign(s.partitions, members());
    const landed = s.step >= 3;
    const read = s.step >= 5;
    const lanes = ends
      .map((end, i) => {
        const from = Math.max(0, end - SHOW);
        const old = Array.from({ length: end - from }, (_, j) => from + j)
          .map((o) => `<span class="cell keyed${o < committed[i] ? " read" : ""}" style="--c:${keyColor(o + i * 3)}">${o}</span>`)
          .join("");
        const isTarget = i === p && s.step >= 2;
        const extra = i === p && landed ? `<span class="cell keyed jy-new${read ? " read" : s.step === 3 ? " glow" : ""}" style="--c:${keyColor(1)}" data-spot="lane">${end}</span>` : `<span class="cell jy-slot${isTarget ? " target" : ""}" ${i === p ? 'data-spot="lane"' : ""}>${isTarget ? end : ""}</span>`;
        const lag = end + (i === p && landed ? 1 : 0) - (committed[i] + (i === p && read ? 1 : 0));
        return `<div class="jy-lane${isTarget ? " hot" : ""}"><span class="lane-name num">P${i}</span><div class="cells">${old}${extra}</div><span class="end num">lag ${lag}</span></div>`;
      })
      .join("");
    const owner = Object.keys(assign).find((m) => assign[m].includes(p));
    const consumers = Object.entries(assign)
      .map(([m, ps]) => {
        const active = m === owner && s.step >= 4;
        const pos = ps.map((q) => `P${q} @ ${committed[q] + (q === p && read ? 1 : 0)}`).join(" · ") || "idle";
        return `<div class="jy-consumer${active ? " active" : ""}${ps.length ? "" : " idle"}" ${m === owner ? 'data-spot="consumer"' : ""}><b class="num">${m}</b><span class="num">${pos}</span></div>`;
      })
      .join("");
    const calc =
      s.step < 2
        ? `<span class="jy-wait">key → partition</span>`
        : k == null
          ? `<span class="num">no key</span><span class="jy-eq">client picks</span><b class="num jy-p">P${p}</b>`
          : `<span class="num">crc32("${esc(k)}")</span><span class="num jy-eq">= ${n(crc32(k))}</span><span class="num jy-eq">mod ${s.partitions} = <b class="jy-p">${p}</b></span>`;
    return `
      <div class="jy-col">
        <p class="small-label">Producer</p>
        <div class="jy-card${s.step <= 1 ? " active" : ""}" data-spot="producer">
          <b>orders-service</b>
          <dl class="jy-msg num"><dt>key</dt><dd>${k == null ? "none" : esc(k)}</dd><dt>value</dt><dd>${esc(msg.id)} · ${esc(msg.dish)} · ₹${msg.amount}${townOrder ? `<br>${esc(msg.customer)} · ${esc(msg.city)} · ${esc(msg.status)}<br>${esc(msg.restaurant)}` : ""}</dd></dl>
        </div>
      </div>
      <div class="jy-col">
        <p class="small-label">Partitioner (in the client)</p>
        <div class="jy-card jy-calc${s.step === 2 ? " active" : ""}" data-spot="partitioner">${calc}</div>
      </div>
      <div class="jy-col jy-topic">
        <p class="small-label">Topic "orders" · ${s.partitions} partition${s.partitions > 1 ? "s" : ""} · on the broker</p>
        ${lanes}
      </div>
      <div class="jy-col">
        <p class="small-label">Group "kitchen-screen"</p>
        <div class="jy-consumers">${consumers}</div>
      </div>`;
  }

  // Where the travelling message sits at each step.
  const SPOT = ["producer", "producer", "partitioner", "lane", "consumer", "consumer"];

  function moveToken() {
    const stageEl = el.querySelector(".jy-stage");
    const token = el.querySelector(".jy-token");
    const target = stageEl.querySelector(`[data-spot="${SPOT[s.step]}"]`);
    if (!target) return;
    const a = stageEl.getBoundingClientRect();
    const b = target.getBoundingClientRect();
    // Sit on the card's edge so the token never hides what the step is about.
    // In the log it melts into its new cell, and a copy leaves for the consumer.
    const spot = SPOT[s.step];
    const x = b.left - a.left + (spot === "consumer" ? b.width - 56 : b.width / 2);
    const y = b.top - a.top + (spot === "producer" ? b.height - 18 : spot === "lane" ? b.height / 2 : 0);
    token.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    token.classList.toggle("done", s.step === 5);
    token.classList.toggle("in-log", spot === "lane");
  }

  function paint() {
    const c = caption();
    const k = key();
    el.querySelector(".jy-cols").innerHTML = stage();
    el.querySelector(".jy-token").textContent = k ?? msg.id;
    el.querySelector(".jy-caption").innerHTML = `
      <ol class="jy-dots">${STEPS.slice(1).map((t, i) => `<li class="${i + 1 < s.step ? "past" : i + 1 === s.step ? "now" : ""}"><button data-act="goto" data-arg="${i + 1}" aria-label="Step ${i + 1}: ${t}">${i + 1}</button><span>${t}</span></li>`).join("")}</ol>
      <p class="jy-text">${c.text}</p>
      ${c.guess ? `<div class="jy-guess"><span class="small-label">Your guess</span>${Array.from({ length: s.partitions }, (_, i) => `<button class="opt small${s.guess === i ? " picked" : ""}" data-act="guess" data-arg="${i}">P${i}</button>`).join("")}</div>` : ""}
      <pre class="jy-code">${esc(c.code)}</pre>`;
    el.querySelector('[data-act="back"]').disabled = s.step === 0;
    el.querySelector('[data-act="next"]').textContent = s.step === 5 ? (townOrder ? "Send again →" : "Send another →") : s.step === 0 ? "Next: send it →" : "Next →";
    el.querySelector('[data-act="play"]').textContent = s.playing ? "Pause" : "Play";
    requestAnimationFrame(moveToken);
  }

  function controls() {
    return `
      <div class="controls wrap">
        <div><span class="small-label">Key</span>${seg("jkey", [["order", "Order ID"], ["customer", townOrder ? "Customer" : "Customer ID"], ["none", "No key"], ["custom", "Type your own"]], s.keyMode)}</div>
        ${s.keyMode === "custom" ? `<input class="jy-input num" value="${esc(s.custom)}" aria-label="Your key" maxlength="24" />` : ""}
        <div><span class="small-label">Partitions</span>${seg("jparts", [1, 2, 3, 4, 6].map((x) => [x, x]), s.partitions)}</div>
        <div class="stepper"><span class="small-label">Consumers</span><button class="icon-btn" data-act="cons" data-arg="-1" ${s.consumers <= 1 ? "disabled" : ""} aria-label="Fewer consumers">−</button><b class="num">${s.consumers}</b><button class="icon-btn" data-act="cons" data-arg="1" ${s.consumers >= 4 ? "disabled" : ""} aria-label="More consumers">+</button></div>
      </div>`;
  }

  function layout() {
    el.innerHTML = `
      <div class="jy-controls">${controls()}</div>
      <div class="jy-stage"><div class="jy-cols"></div><div class="jy-token" aria-hidden="true"></div></div>
      <div class="jy-caption" aria-live="polite"></div>
      <div class="jy-nav">
        <button class="btn small ghost" data-act="back">← Back</button>
        <button class="btn small ghost" data-act="play">Play</button>
        <button class="btn small" data-act="next">Next →</button>
      </div>`;
    paint();
  }

  // Changing the setup starts the current message over.
  const restart = () => {
    s.step = 0;
    s.guess = null;
    msg.spread = null;
    stop();
  };
  function stop() {
    s.playing = false;
    clearInterval(timer);
  }
  function next() {
    if (s.step < 5) {
      s.step++;
      if (s.step === 5) stop();
      return paint();
    }
    // Keep this message in the log and start the next one.
    const p = partition();
    ends[p]++;
    committed[p] = ends[p];
    nextId++;
    newMsg();
    s.step = 0;
    s.guess = null;
    paint();
  }

  el.onclick = (e) => {
    const b = e.target.closest("[data-act],[data-seg]");
    if (!b || b.disabled) return;
    const a = b.dataset.act;
    if (b.dataset.seg === "jkey") {
      s.keyMode = b.dataset.v;
      restart();
      return layout();
    }
    if (b.dataset.seg === "jparts") {
      s.partitions = Number(b.dataset.v);
      newTopic();
      restart();
      return layout();
    }
    if (a === "cons") {
      s.consumers += Number(b.dataset.arg);
      restart();
      return layout();
    }
    if (a === "next") return (stop(), next());
    if (a === "back") return (stop(), s.step--, paint());
    if (a === "goto") return (stop(), (s.step = Number(b.dataset.arg)), paint());
    if (a === "guess") {
      s.guess = Number(b.dataset.arg);
      return paint();
    }
    if (a === "play") {
      if (s.playing) return (stop(), paint());
      if (s.step === 5) next();
      s.playing = true;
      paint();
      timer = setInterval(() => {
        if (!el.isConnected || !s.playing) return stop();
        next();
      }, reduced ? 2200 : 1800);
    }
  };
  el.oninput = (e) => {
    if (!e.target.classList.contains("jy-input")) return;
    s.custom = e.target.value.trim();
    restart();
    paint();
  };
  addEventListener("resize", () => el.isConnected && moveToken());
  layout();
}

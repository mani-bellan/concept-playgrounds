const rupees = value => `₹${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

// Each lab starts with the first option in every group. Recompute from the same
// input each time so comparing two policies doesn't require resetting the lab.
export const labs = {
  db: {
    goal: "Make a failed receipt write leave no order behind. Then try a healthy checkout.",
    controls: [
      ["Save order and receipt", "Separately", "One transaction"],
      ["Receipt write", "Fails", "Succeeds"],
    ],
    run({ id, amount }, atomic, healthy) {
      const saved = healthy || !atomic;
      const ok = !healthy && !saved;
      const writes = `INSERT INTO orders (id, amount) VALUES (:id, :amount);
INSERT INTO receipts (order_id) VALUES (:id);`;
      return {
        headers: ["Table", "Write attempt", "Stored after checkout"],
        rows: [
          ["orders", "Succeeded", saved ? `${id} · ${rupees(amount)}` : "Empty"],
          ["receipts", healthy ? "Succeeded" : "Failed", healthy ? id : "Empty"],
        ],
        ok,
        feedback: healthy ? "Both writes worked. Force a receipt failure to test whether the first write survives."
          : ok ? "Rollback undid the order too. A transaction saves both writes or neither."
          : "The order was already committed when the receipt failed. Can you commit them together?",
        code: atomic ? `BEGIN;\n${writes}\n${healthy ? "COMMIT;" : "ROLLBACK;  -- on error"}` : `-- Autocommit after each statement\n${writes}`,
      };
    },
  },

  cdc: {
    goal: "Keep one current row per order even when an older change arrives again. Higher log positions are newer.",
    controls: [
      ["Apply changes", "Append rows", "Replace by ID", "Keep newest by ID"],
      ["Delivery", "Replay first event", "In order"],
    ],
    run({ id, status }, mode, inOrder) {
      const events = [{ pos: 41, state: "Placed" }, { pos: 42, state: status }];
      if (!inOrder) events.push(events[0]);
      let copy = [];
      const rows = events.map(event => {
        if (!mode) copy.push(event);
        else if (mode === 1 || !copy.length || event.pos > copy[0].pos) copy = [event];
        return [event.pos, event.state, copy.map(row => row.state).join(", ")];
      });
      const current = copy.length === 1 && copy[0].state === status;
      return {
        headers: ["Log position", "Incoming", `${id} after each change`], rows,
        ok: current && !inOrder,
        feedback: copy.length > 1 ? "Appending preserves history, but the current view needs just one row."
          : !current ? "The replay moved the order backwards. Check the log position before replacing a row."
          : inOrder ? "The copy matches. Replay the first event to test your rule."
          : `Position 41 was ignored on replay. The copy still says ${status}.`,
        code: `INSERT INTO current_orders (id, status, pos)
VALUES (:id, :status, :pos)${mode ? `
ON CONFLICT (id) DO UPDATE SET
  status = excluded.status, pos = excluded.pos${mode === 2 ? "\nWHERE excluded.pos > current_orders.pos" : ""}` : ""};`,
      };
    },
  },

  spark: {
    goal: "Shuffle 12 orders across workers. Nine share a city. Finish in four seconds or less at one second per row per worker.",
    controls: [
      ["Partition by", "City", "Order number"],
      ["Workers", "2", "3", "4"],
    ],
    run({ city }, byOrder, extra) {
      const count = 2 + extra;
      const loads = Array(count).fill(0);
      // Numeric city codes: 0 is this order's city; 1–3 are other cities.
      for (let i = 0; i < 12; i++) {
        const key = byOrder ? i : Math.max(0, i - 8);
        loads[key % count]++;
      }
      const seconds = Math.max(...loads);
      return {
        headers: ["Worker", "Rows", "Processing time"],
        rows: loads.map((load, i) => [i + 1, load, `${load} s`]),
        bars: loads.map(load => load / 12),
        ok: seconds <= 4,
        feedback: `Job time: ${seconds} s. ` + (!byOrder ? `All nine ${city} orders land on worker 1. This imbalance is called skew.`
          : seconds > 4 ? "Work is evenly split. Can more workers finish sooner?" : "The slowest worker sets the finish time. Splitting the city across workers paid off."),
        code: `# PySpark RDD: one partition per worker here
# city codes: 0 × 9, then 1, 2, 3; order numbers: 0–11
pairs = orders.map(lambda row: (row.${byOrder ? "order_number" : "city_code"}, row))
shuffled = pairs.partitionBy(${count}, lambda key: key)
# destination = key % ${count}`,
      };
    },
  },

  model: {
    goal: "Report the original order amount by city, before refunds or cancellations. Count the order once despite two status updates.",
    controls: [
      ["Fact table · one row per", "Status update", "Order"],
      ["Dimension · group by", "Restaurant", "City"],
    ],
    run({ id, amount, status, restaurant, city }, byOrder, byCity) {
      const facts = byOrder ? [status] : ["Placed", status];
      const total = facts.reduce(sum => sum + Number(amount), 0);
      const dim = byCity ? "city" : "restaurant";
      return {
        headers: [byCity ? "City" : "Restaurant", `Facts for ${id}`, "Sum"],
        rows: [[byCity ? city : restaurant, facts.join(" + "), rupees(total)]],
        ok: !!byOrder && !!byCity,
        feedback: !byOrder ? `Each update repeats ${rupees(amount)}. Choose a fact table whose rows represent what you want to count.`
          : !byCity ? "The amount is right. Which dimension tells you where the order happened?"
          : "The fact supplies one amount per order. The city dimension supplies its label.",
        code: `SELECT d.name, SUM(f.original_amount)
FROM fact_${byOrder ? "orders" : "status_updates"} AS f
JOIN dim_${dim} AS d ON d.id = f.${dim}_id
GROUP BY d.name;`,
      };
    },
  },

  scheduler: {
    goal: "The first import fails, but the next attempt will work. Publish today’s order only after the import succeeds.",
    controls: [
      ["Start report", "At the same time", "After successful import"],
      ["Import retries", "None", "Once"],
    ],
    run({ id }, wait, retry) {
      const rows = [["09:00", "Import", "Failed"]];
      if (!wait) rows.push(["09:00", "Report", "Published yesterday’s data"]);
      if (retry) rows.push(["09:01", "Retry import", `Loaded ${id}`]);
      if (wait) rows.push([retry ? "09:02" : "—", "Report", retry ? `Published ${id}` : "Blocked"]);
      return {
        headers: ["Time", "Task", "Result"], rows,
        ok: !!wait && !!retry,
        feedback: !wait ? "The report ran too soon. A later import won’t fix a report that already went out."
          : !retry ? "The dependency prevented a stale report. Give the failed import another chance."
          : "The retry recovered the missing data. The dependency kept the report waiting until it was safe to publish.",
        code: `# Airflow tasks inside a DAG
load = import_orders.override(retries=${retry},
    retry_delay=timedelta(minutes=1))()
report = publish_report()${wait ? "\nload >> report" : "\n# No dependency: both are ready at 09:00"}`,
      };
    },
  },

  quality: {
    goal: "Alert on both broken batches without waking anyone for a healthy one. Healthy data is at most 15 minutes old with unique order IDs.",
    controls: [
      ["Alert when age exceeds", "60 min", "15 min", "5 min"],
      ["Check for repeated IDs", "Off", "On"],
    ],
    run({ id }, threshold, unique) {
      const limit = [60, 15, 5][threshold];
      const batches = [[10, [id]], [40, [id]], [2, [id, id]]];
      const rows = batches.map(([age, ids]) => {
        const repeated = new Set(ids).size < ids.length;
        const alert = age > limit || (unique && repeated);
        return [`${age} min`, ids.join(", "), alert ? "Alert" : "Quiet"];
      });
      const answers = ["Quiet", "Alert", "Alert"];
      const mismatch = rows.findIndex((row, i) => row[2] !== answers[i]);
      return {
        headers: ["Batch age", "Order IDs", "Monitor"], rows,
        ok: mismatch === -1,
        feedback: ["False alarm: the 10-minute batch meets the freshness target.", "Missed delay: 40 minutes is too old.", "Missed duplicate: even a fresh batch can count an order twice."][mismatch]
          ?? "Freshness catches late deliveries. Uniqueness catches duplicate rows. The healthy batch stays quiet.",
        code: `SELECT MAX(age_minutes) > ${limit}${unique ? "\n    OR COUNT(*) > COUNT(DISTINCT order_id)" : ""} AS alert
FROM batch;`,
      };
    },
  },

  ai: {
    goal: "Answer “How much did the order originally cost?” with a cited fact. Search by meaning, then give the best match to the answer writer.",
    controls: [
      ["Search terms", "Order status", "Order cost", "Order location"],
      ["Writer receives", "Question only", "Question + top match"],
    ],
    run({ id, city, status, amount }, topic, context) {
      // Tiny hand-built embeddings, not a call to a hosted model.
      const query = [1, 0, 0, 0];
      query[topic + 1] = 1;
      const docs = [
        ["A", `${id} is ${status}.`, [1, 1, 0, 0]],
        ["B", `${id} originally cost ${rupees(amount)}.`, [1, 0, 1, 0]],
        ["C", `${id} was placed in ${city}.`, [1, 0, 0, 1]],
      ];
      const ranked = docs.map(([source, fact, vector]) => {
        const dot = vector.reduce((sum, v, i) => sum + v * query[i], 0);
        const cosine = dot / (Math.hypot(...query) * Math.hypot(...vector));
        return { citation: `[${source}] ${fact}`, vector, cosine };
      }).sort((a, b) => b.cosine - a.cosine);
      const rows = ranked.map(doc => [doc.citation, doc.vector.join(" "), doc.cosine.toFixed(2)]);
      const ok = !!context && ranked[0].vector[2] === 1;
      return {
        headers: ["Source fact", "Vector", "Cosine"], rows, ok,
        note: `Query: ${query.join(" ")} · Bits mean order, status, cost, location. A cosine of 1 means the directions match.`,
        feedback: ok ? `Answer: ${ranked[0].citation} The retrieved fact supports the answer.`
          : !context ? "Answer: not enough evidence. Search results can’t help the writer unless you pass them along."
          : "Answer: cost unknown. The top match has no price. Try terms closer to the question.",
        code: `# Toy retrieval + extractive answer (pseudocode)
query = [${query.join(", ")}]
def cosine(v):
    return dot(query, v) / (norm(query) * norm(v))
best = max(docs, key=lambda d: cosine(d.vector))
context = ${context ? "[best]" : "[]"}
return quote_cost_or_abstain(context)`,
      };
    },
  },
};

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

export function lab(root, id, order, complete) {
  const { goal, controls, run } = labs[id];
  const panel = element("section");
  panel.className = "lab";
  const values = controls.map(() => 0);
  const output = element("div");
  const feedback = element("p");
  feedback.setAttribute("role", "status");
  const details = element("details");
  const code = element("pre");
  details.append(element("summary", "Inspect code"), code);
  let completed = false;

  function update() {
    const result = run(order, ...values);
    const table = element("table");
    const head = table.createTHead().insertRow();
    for (const header of result.headers) head.append(element("th", header));
    const body = table.createTBody();
    result.rows.forEach((row, i) => {
      const tr = body.insertRow();
      for (const value of row) tr.insertCell().textContent = value;
      if (result.bars) tr.lastChild.style.setProperty("--load", `${result.bars[i] * 100}%`);
    });
    output.replaceChildren(table);
    if (result.note) output.prepend(element("p", result.note));
    feedback.classList.toggle("solved", result.ok);
    feedback.textContent = (result.ok ? "✓ " : "") + result.feedback;
    code.textContent = result.code;
    if (result.ok && !completed) {
      completed = true;
      complete();
    }
  }

  panel.append(element("strong", goal));
  controls.forEach(([label, ...options], i) => {
    const group = element("fieldset");
    group.append(element("legend", label));
    options.forEach((option, j) => {
      const button = element("button", option);
      button.type = "button";
      button.setAttribute("aria-pressed", String(j === 0));
      button.addEventListener("click", () => {
        group.querySelector('[aria-pressed="true"]').setAttribute("aria-pressed", "false");
        button.setAttribute("aria-pressed", "true");
        values[i] = j;
        update();
      });
      group.append(button);
    });
    panel.append(group);
  });
  panel.append(output, feedback, details);
  root.replaceChildren(panel);
  update();
}

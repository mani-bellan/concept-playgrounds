export function create({ id, customer, city, amount, status }) {
  const net = status === "Delivered" ? amount : 0;
  return {
    name: "Data Detective",
    title: "Can you trust the dinner report?",
    intro: `${customer} has one receipt for ₹${amount} in ${city}. The report shows two. Follow the copies of ${id} and decide what’s safe to publish.`,
    chapters: [
      {
        title: "Data quality · What counts as one?",
        lesson: "Start with the grain: what does one row represent? In a current orders table we want one row per order. Check that each ID is present (completeness) and appears only once (uniqueness). A valid amount follows our rules, but only comparison with the receipt tells us whether it’s accurate.",
        everyday: "Two kitchen tickets for one pizza can both have perfectly legible prices. Count the ticket numbers before making the second pizza.",
        example: `Two copies of ${id} make original order value look like ₹${amount * 2} instead of ₹${amount}. Even if the status is Cancelled and net sales stay at zero, the order count is still wrong.`,
        code: `-- Each result needs investigation\nSELECT order_id, COUNT(*) AS copies\nFROM current_orders\nGROUP BY order_id\nHAVING order_id IS NULL OR COUNT(*) > 1;`,
        source: ["dbt · Data tests", "https://docs.getdbt.com/docs/build/data-tests"],
        quiz: [
          { q: "An event log has Placed and Delivered for the same ID. What should you check before deleting either row?", options: ["Which row is cheaper", "Whether each row represents a change or a whole order", "Whether both arrived today"], answer: 1, why: "Two different changes can share an order ID. An event log might need a unique event ID instead." },
          { q: `A copy says ₹${amount + 10}. It passed the positive amount test. What failed?`, options: ["Accuracy against the receipt", "ID uniqueness", "Amount completeness"], answer: 0, why: `A positive number is allowed, but the receipt says ₹${amount}. A range check can’t verify the exact sale.` },
        ],
      },
      {
        title: "Lineage · Follow the money",
        lesson: "Lineage maps how data gets from a source to its readers. Trace upstream to find where a value first went wrong. Trace downstream to find which reports might need correction. A map at column level lets you distinguish readers of the price from readers of the address.",
        everyday: "If a sauce tastes strange, trace it back to a jar. Then check which dishes used that jar before calling every diner.",
        example: `${id} is ${status}. The city report groups by ${city} and adds ₹${net}: here only Delivered orders earn sales. The dispatch list reads city and ID but never amount. A price error alone can’t change that list.`,
        code: `-- current_orders → city_sales\nSELECT city, SUM(CASE WHEN status = 'Delivered'\n  THEN amount ELSE 0 END) AS sales\nFROM current_orders GROUP BY city;\n\n-- current_orders → dispatch_list\nSELECT order_id, city FROM current_orders;`,
        source: ["OpenLineage · Column lineage", "https://openlineage.io/docs/spec/facets/dataset-facets/column_lineage_facet/"],
        quiz: [
          { q: "Checkout and current_orders agree. The city report is wrong. Where do you look next?", options: ["The dispatch list", "The checkout form", "The grouping and sales calculation"], answer: 2, why: "Compare the input with the first disputed output. A filter or grouping mistake could change the result there." },
          { q: "A city was entered incorrectly. Which readers should you check?", options: ["Dispatch only", "Both dispatch and city sales", "City sales only"], answer: 1, why: "One displays the city and the other uses it as a grouping key. Check actual impact before announcing wrong totals." },
        ],
      },
      {
        title: "Observability · A green job, a quiet till",
        lesson: "A successful job can copy an old file. Monitor the data itself over time: freshness measures how recently the source updated, volume counts what arrived, and a distribution shows how values are spread. Compare with a similar period and investigate unusual changes before calling them errors.",
        everyday: "A courier arrives on time with yesterday’s paper. Look at the date on the front page, not just the delivery time.",
        example: `At 19:30 the newest source update in ${city} is 19:08. That’s 22 minutes old against a 15-minute promise. A 19:29 update from another city would hide the delay in a single overall maximum.`,
        code: `-- Compare each city's newest timestamp to the clock\nSELECT city, MAX(source_updated_at) AS newest,\n       COUNT(*) AS rows_seen\nFROM arrivals GROUP BY city;\n-- Also compare with the expected list of cities:\n-- a missing city won't produce a group.`,
        source: ["dbt · Source freshness", "https://docs.getdbt.com/docs/deploy/source-freshness"],
        quiz: [
          { q: "At 19:30, which timestamp just meets an at-most-15-minute target?", options: ["19:15", "19:14", "19:08"], answer: 0, why: "Exactly 15 minutes is allowed. Alert when age exceeds 15 minutes." },
          { q: "Every city has a fresh row, but only half the usual dinner orders arrived. What reveals this?", options: ["Job exit code", "Latest timestamp", "Row count versus comparable dinners"], answer: 2, why: "One new row can satisfy a freshness check. Low volume warrants investigation, though demand could also have changed." },
        ],
      },
      {
        title: "Schema drift · The vanishing price",
        lesson: "A schema describes the fields a reader expects, including names and types. Drift is a change to that shape. A reader that ignores unknown keys can accept a new note, but renaming a required key removes the old one. Quarantine means keeping suspect records aside with a reason so they can be repaired and replayed.",
        everyday: "Add a comments box to a form and the clerk can ignore it. Move the price into a box with a new label and the old scanning machine may see a blank.",
        example: `Checkout sends total instead of amount for ${id}. A reader that substitutes zero would silently erase ₹${amount} of original value. Keep the raw receipt until the seller confirms whether total includes fees.`,
        code: `# Whole rupees in this feed; ignore extra keys\ndef valid_price(row):\n    price = row.get('amount')\n    return type(price) is int and price > 0\n\nprint(valid_price({'total': ${amount}}))  # False`,
        source: ["JSON Schema · Required and additional properties", "https://json-schema.org/understanding-json-schema/reference/object"],
        quiz: [
          { q: "Which change passes the price check above?", options: ["Send amount as quoted digits", "Keep the integer amount and add note", "Rename amount to price"], answer: 1, why: "This reader checks one required key and its type. A reader that forbids additional properties could behave differently." },
          { q: "Why keep the original failed record?", options: ["To make the feed fresher", "To count it as a free order", "To diagnose and replay after correction"], answer: 2, why: "Save the evidence and failure reason outside published data. Check IDs on replay to avoid creating another copy." },
        ],
      },
      {
        title: "Contracts · Agree before shipping",
        lesson: "A data contract records what a producer promises its readers. Specify the row meaning, units, required fields, delivery target and owner. Test proposed changes against existing readers before release. Keep monitoring real deliveries too: a sample can’t promise tomorrow’s file will arrive.",
        everyday: "A bakery agrees to deliver twelve loaves by seven and gives you a number to call. Checking the order form today and counting the loaves tomorrow solve different problems.",
        example: `Checkout wants to send ${amount * 100} paise in place of ₹${amount}. Both are integers. Add amount_paise alongside amount, compare the two, migrate readers, then retire the old field after agreement.`,
        code: `# Checkout owns current_orders v1\n# One row per order; update each active city within 15 min\n# amount = original whole rupees, even after a refund\nassert row['amount'] * 100 == row['amount_paise']`,
        source: ["dbt · Model contracts", "https://docs.getdbt.com/docs/mesh/govern/model-contracts"],
        quiz: [
          { q: "Which rule catches a unit mistake when both fields exist?", options: ["Both values are integers", "Paise equals 100 times rupees", "Both values are positive"], answer: 1, why: "A type check can’t distinguish rupees from paise. The conversion tests their relationship." },
          { q: "When can Checkout safely remove amount?", options: ["After confirming all dependent readers have migrated", "As soon as the new field is present", "When today’s feed arrives on time"], answer: 0, why: "Use lineage and reader tests to verify the migration. Agree on a retirement date with owners." },
        ],
      },
    ],
    incidents: [
      {
        title: "The three-topping multiplier",
        story: `The kitchen adds a toppings breakdown. The new report values ${id} at ₹${amount * 3}.`,
        evidence: [`One order row at ₹${amount}`, "Three matching topping rows", "Three rows after joining on order ID"],
        q: "Where did the extra money appear?", options: ["Checkout charged three times", "The join repeated the order amount", "The import was late"], answer: 1,
        why: "Each topping gets a copy of the same order value. Summing after the join counts it three times.",
        fix: "Group toppings into one row per order before joining. Compare totals before and after. Don’t sum distinct prices: two genuine orders can cost the same.",
      },
      {
        title: "A city falls silent",
        story: "The dinner feed meets its overall freshness target, but local dispatchers are calling about missing orders.",
        evidence: ["Clock: 20:00 · overall newest: 19:59", `${city}: latest imported update 19:20`, "Checkout has local orders through 19:58"],
        q: "What should the on-call engineer inspect first?", options: ["The global time zone setting", "The sales formula", `The import path for ${city}`], answer: 2,
        why: "Local updates exist upstream but haven’t reached the feed. The overall maximum only needs one healthy city.",
        fix: "Compare local source and import positions, restore the stalled delivery and replay missing IDs. Monitor age for each expected city, including absent ones.",
      },
      {
        title: "The invisible refunds",
        story: "Refunded orders start contributing to sales after a report rewrite. The raw receipts haven’t changed.",
        evidence: ["Old rule: include Delivered only", "New rule: exclude Cancelled only", "Refunded is a valid status"],
        q: "Which change restores the sales promise?", options: ["Include only Delivered in sales", "Remove refunded orders from checkout", "Rename the status column"], answer: 0,
        why: "Refunded is not Cancelled, so it slips through the new filter. The records are valid; the interpretation changed.",
        fix: "Restore the inclusion rule. Test all three statuses, rebuild affected sales periods and notify readers of those totals. Keep refund history intact.",
      },
      {
        title: "A price dressed as text",
        story: "Only receipts from the new mobile build fail the warehouse import.",
        evidence: [`Old payload: {"amount": ${amount}}`, `New payload: {"amount": "₹${amount}"}`, "Reader requires an integer"],
        q: "What broke?", options: ["The order ID rule", "The field type agreement", "The delivery interval"], answer: 1,
        why: "A display label is a string, even if a person can read a price inside it.",
        fix: "Keep the formatted label in the app and send a numeric amount. Quarantine failed payloads, verify units before recovery and run a reader test on future builds.",
      },
    ],
    labs: [
      {
        title: "Keep the first valid receipt",
        task: "Separate missing prices from repeat IDs. Move the missing-price row to the front and predict whether it will block the valid receipt.",
        hint: "Only add an ID to seen after the row passes validation. Here the valid copies are identical, not later updates.",
        code: `receipt = {'id': '${id}', 'amount': ${amount}}\nrows = [receipt, receipt.copy(), {'id': '${id}'}]\nseen = set()\ntotal = 0\nfor row in rows:\n    price = row.get('amount')\n    if type(price) is not int or price <= 0:\n        print('bad price')\n    elif row['id'] in seen:\n        print('repeat')\n    else:\n        seen.add(row['id'])\n        total += price\nprint('original value:', total)`,
        expected: `repeat\nbad price\noriginal value: ${amount}`,
        check: { q: "What changes if the invalid row arrives first?", options: ["Total falls to zero", "Only the warning order changes", "Total doubles"], answer: 1, why: "The invalid row never claims the ID. One valid copy is still accepted." },
      },
      {
        title: "Find every reader at risk",
        task: "Walk from a changed price to all dependent outputs. Then start at city instead and follow the extra branch.",
        hint: "pending holds unexplored names. Each arrow points from input to reader. The set prevents repeated visits.",
        code: `readers = {\n    'amount': ['city_sales'],\n    'city': ['city_sales', 'dispatch'],\n    'city_sales': ['dinner_email', 'dashboard'],\n}\npending = ['amount']\nvisited = set()\nwhile pending:\n    name = pending.pop()\n    if name not in visited:\n        visited.add(name)\n        pending.extend(readers.get(name, []))\nprint(', '.join(sorted(visited)))`,
        expected: "amount, city_sales, dashboard, dinner_email",
        check: { q: "Starting at city, which additional reader appears?", options: ["dispatch", "amount", "checkout"], answer: 0, why: "Dispatch uses city directly. Sharing a reader with amount doesn’t make amount a downstream output of city." },
      },
      {
        title: "Catch a missing delivery",
        task: "At 20:00 check every expected feed, including one with no timestamp. Change the 15-minute limit to 10 and compare the alerts.",
        hint: "Start from the schedule, not the arrivals. Subtract complete timestamps so a delay can cross an hour or midnight.",
        code: `from datetime import datetime\nnow = datetime.fromisoformat('2026-01-02T20:00')\nlatest = {'orders': '2026-01-02T19:45',\n          'refunds': '2026-01-02T19:38'}\nlimit = 15\nfor feed in ['orders', 'refunds', 'menus']:\n    if feed not in latest:\n        print(feed, 'missing')\n        continue\n    age = now - datetime.fromisoformat(latest[feed])\n    minutes = age.total_seconds() / 60\n    if minutes > limit:\n        print(feed, 'late', int(minutes))`,
        expected: "refunds late 22\nmenus missing",
        check: { q: "Which feed adds an alert at a 10-minute limit?", options: ["menus", "refunds", "orders"], answer: 2, why: "Orders was exactly 15 minutes old. Refunds and menus already triggered alerts." },
      },
    ],
    game: {
      title: "Night shift · The hundredfold spike",
      rules: "A manager spots a hundredfold jump in mobile v2 dinner sales. Play the detective: choose one next move per clue, from first call to closing the case.",
      rounds: [
        { q: "The sales chart jumps at 18:00. What separates more customers from larger recorded prices?", options: ["Compare order counts and average prices before and after", "Count dashboard visits", "Check the last refresh only"], answer: 0, why: "Total value equals order count times average value. Split the jump into its two parts." },
        { q: `Count is flat. ${customer}’s receipt says ₹${amount}, but the feed says ${amount * 100}. What do you ask Checkout?`, options: ["Did the city change?", "Did the currency unit change?", "Did dinner start earlier?"], answer: 1, why: "A factor of 100 suggests paise. Verify the unit rather than correcting every row on a guess." },
        { q: "Checkout confirms only mobile v2 changed units. How do you contain the damage?", options: ["Divide all prices by 100", "Delete all mobile history", "Hold v2 rows and mark affected reports incomplete"], answer: 2, why: "Separate the affected version. Readers need to know that the remaining totals are partial." },
        { q: "The dashboard and a payout file read city_sales. Who needs warning?", options: ["Both owners", "Only the dashboard owner", "Only new mobile users"], answer: 0, why: "Both consume the suspect output. Stop affected payments before release and verify which periods were used." },
        { q: "The version-specific conversion is ready. How do you repair an already loaded period?", options: ["Append corrected rows", "Replace affected rows by ID and reconcile against receipts", "Wait for tomorrow’s refresh"], answer: 1, why: "Appending leaves the wrong rows in place. Reconcile both counts and values before republishing." },
        { q: "Both versions use integers. Which release check best protects against a repeat?", options: ["Require a positive price", "Check the file date", "Test that both versions yield the same rupees for a known receipt"], answer: 2, why: "A known receipt tests the meaning of the number across versions. Write the units into the agreement too." },
      ],
    },
    simulator: receiptDesk(id, amount, status),
  };
}

function receiptDesk(id, amount, status) {
  // Each delivery is a new snapshot. A replay within it is an identical copy.
  const receipt = { id, amount, status };
  const extra = { id: "QB-1043", amount: 120, status: "Delivered", note: "Gate 2" };
  const renamed = { id: "QB-1044", total: 80, status: "Delivered" };
  const snapshots = [
    ["18:00", [receipt, extra]],
    ["18:10", [receipt, receipt, extra]],
    ["18:20", [receipt, receipt, extra, renamed]],
  ];
  return {
    title: "Guard the dinner report",
    goal: `Each snapshot should publish ${id} once (₹${amount}, ${status}) plus a ₹120 delivery with an optional note. Quarantine only replays and rows missing amount. Page the owner only when at least two rows fail in one snapshot.`,
    controls: [
      ["Price rule", "No check", "Require amount", "Also forbid notes"],
      ["Repeated IDs", "Allow", "Flag later copies"],
      ["On failure", "Publish anyway", "Quarantine row", "Hold snapshot"],
      ["Page at", "1 failure", "2 failures", "3 failures"],
    ],
    run([price, unique, action, threshold]) {
      const results = snapshots.map(([time, input]) => {
        const seen = new Set();
        const failed = [];
        const passed = [];
        for (const row of input) {
          if (price && !("amount" in row)) failed.push("missing amount");
          else if (price === 2 && "note" in row) failed.push("note");
          else if (unique && seen.has(row.id)) failed.push("replay");
          else {
            passed.push(row);
            seen.add(row.id);
          }
        }
        const published = action === 0 ? input : action === 2 && failed.length ? [] : passed;
        const held = input.length - published.length;
        const page = failed.length >= threshold + 1;
        // Reports skip missing prices but still count their rows.
        const original = published.reduce((sum, row) => sum + (row.amount ?? 0), 0);
        const sales = published.reduce((sum, row) => sum + (row.status === "Delivered" ? row.amount ?? 0 : 0), 0);
        return { time, input, failed, published, held, page, original, sales };
      });
      const pages = results.filter(result => result.page);
      const clean = results.every(({ published }) => published.length === 2 && published[0] === receipt && published[1] === extra);
      const ok = clean && pages.length === 1 && pages[0] === results[2];
      const steps = results.map(({ time, input, failed, held, published }) => {
        const receipts = input.map(row => {
          const price = row.amount === undefined ? "total instead of amount" : `₹${row.amount}`;
          return `${row.id} (${price}${row.note ? ", note" : ""})`;
        });
        return [time, `${receipts.join(" · ")}. ${failed.length} flagged, ${held} held. The report counts ${published.length} rows; it skips missing prices in sums and counts only Delivered prices toward net sales.`];
      });
      return {
        headers: ["Snapshot", "Flags", "Held", "Published", "Original", "Net sales", "Owner"],
        rows: results.map(r => [r.time, r.failed.join(" + ") || "None", r.held, r.published.length, `₹${r.original}`, `₹${r.sales}`, r.page ? "Page" : "Quiet"]),
        stats: [["Rows held", results.reduce((sum, r) => sum + r.held, 0)], ["Pages", pages.length], ["Target original", `₹${amount + 120}`]],
        steps,
        ok,
        feedback: !unique ? `At 18:10 a retry sends ${id} twice. Check IDs within each snapshot, even if net sales look right.`
          : !price ? "At 18:20 QB-1044 sends total instead of amount. A missing price can inflate the count without changing the sum."
          : price === 2 ? "QB-1043 has a valid price and an optional note. Don’t flag a field the report can ignore."
          : !action ? "An alert doesn’t remove a row. The report still reads both copies."
          : action === 2 ? "Holding a whole snapshot removes good orders too. Keep publishing valid rows."
          : !ok ? "Record every failure, but wake the owner only for the two failures at 18:20."
          : "Each snapshot publishes two good orders. The single retry stays in quarantine without a page. At 18:20 both failures are held and the owner gets one page.",
        code: `# Python · run separately for each snapshot\nseen, good, bad = set(), [], []\nfor row in snapshot:\n    invalid = ${["False", "'amount' not in row", "'amount' not in row or 'note' in row"][price]}\n    if invalid${unique ? " or row['id'] in seen" : ""}:\n        bad.append(row)\n    else:\n        seen.add(row['id'])\n        good.append(row)\npublished = ${["snapshot", "good", "[] if bad else good"][action]}\npage = len(bad) >= ${threshold + 1}\noriginal = sum(r.get('amount', 0) for r in published)\nsales = sum(r.get('amount', 0) for r in published\n            if r['status'] == 'Delivered')`,
      };
    },
  };
}

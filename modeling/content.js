const money = n => `₹${n.toLocaleString("en-IN")}`;

function simulator({ id, customer, city, amount, status, count = 1 }) {
  const next = city === "Mumbai" ? "Pune" : "Mumbai";
  const first = amount * count;
  const total = first + 300;
  // Keep a batch of identical receipts compressed; each has its own order ID.
  const sales = [
    { day: 4, count, amount, city, status },
    { day: 5, count: 1, amount: 300, city: next, status: "Delivered" },
  ];
  return {
    title: "The moving customer",
    goal: `Count each checkout once, even if later cancelled or refunded. Day 4: ${id}${count > 1 ? ` and ${count - 1} copies` : ""} in ${city} (${money(first)}). At the start of day 5, ${customer} moves to ${next} and orders again (${money(300)}). Match both city totals using the customer profile at checkout.`,
    controls: [
      ["Fact grain", "Per update", "Per order"],
      ["City history", "Overwrite · Type 1", "Keep versions · Type 2"],
      ["Match customer ID plus…", "Nothing", "Current flag", "Include end day", "Exclude end day"],
    ],
    run([orders, history, join]) {
      const facts = orders ? sales : sales.flatMap(s => [{ ...s, status: "Placed" }, s]);
      const profiles = history
        ? [{ city, start: 1, end: 5 }, { city: next, start: 5, end: null }]
        : [{ city: next, start: 1, end: null }];
      const groups = new Map();
      let input = 0, output = 0, sum = 0, misplaced = 0;
      for (const fact of facts) {
        input += fact.count;
        for (const p of profiles) {
          if (join === 1 && p.end !== null) continue;
          if (join >= 2 && fact.day < p.start) continue;
          if (join >= 2 && p.end !== null && (join === 2 ? fact.day > p.end : fact.day >= p.end)) continue;
          const row = groups.get(p.city) ?? [p.city, 0, 0];
          row[1] += fact.count;
          row[2] += fact.amount * fact.count;
          groups.set(p.city, row);
          output += fact.count;
          sum += fact.amount * fact.count;
          if (p.city !== fact.city) misplaced += fact.count;
        }
      }
      const rows = [...groups.values()].sort(([a], [b]) => a.localeCompare(b));
      const condition = ["", "\n AND d.end_day IS NULL",
        "\n AND f.order_day >= d.start_day\n AND (d.end_day IS NULL OR f.order_day <= d.end_day)",
        "\n AND f.order_day >= d.start_day\n AND (d.end_day IS NULL OR f.order_day < d.end_day)"][join];
      const ok = output === count + 1 && sum === total && misplaced === 0;
      return {
        headers: ["Profile city", "Joined rows", "Original ₹"], rows,
        bars: rows.map(row => row[2] / sum),
        stats: [["Fact rows", input], ["After join", output], ["Wrong city", misplaced], ["Reported", money(sum)]],
        steps: [
          ["Read receipts", `Day 4: ${count} × ${money(amount)} (${status}). Day 5: 1 × ₹300 (Delivered). Original value: ${money(total)}.`],
          ["Choose rows", orders ? `One final row per order keeps ${count + 1} amounts.` : `Placed and final status both carry the full price. That gives ${input} amounts.`],
          ["Move house", history ? `${city} starts day 1 and ends just before day 5. ${next} starts day 5 and has no end yet.` : `One profile since day 1. The city now reads ${next}, even for old orders.`],
          ["Join profiles", `${input} input rows become ${output}. ${output - input} extra matches; ${misplaced} rows carry a city different from checkout.`],
          ["Group by city", `Sum the joined amounts: ${money(sum)}. Compare with ${money(first)} in ${city} and ₹300 in ${next}.`],
        ],
        ok,
        feedback: !orders ? "Both status messages describe the same purchase. Start with one price per checkout."
          : !history ? `The only profile says ${next}. No date filter can recover ${city} after an overwrite.`
          : join === 0 ? "Both versions have the same customer ID. Every sale matches twice."
          : join === 1 ? "The grand total balances, but today’s address moved yesterday’s sale."
          : join === 2 ? "Day 5 matches both profiles. The old end is the first day the new address applies."
          : "Each order found exactly one profile, including the order on moving day. Both cities balance.",
        code: `SELECT d.city, COUNT(*), SUM(f.amount)
FROM ${orders ? "fact_orders" : "fact_updates"} AS f
JOIN ${history ? "customer_versions" : "customer_overwrite"} AS d
  ON f.customer_id = d.customer_id${condition}
GROUP BY d.city
ORDER BY d.city;`,
      };
    },
  };
}

export function create(order) {
  const { id, customer, city, amount, status, restaurant, item } = order;
  const price = money(amount);
  return {
    name: "Warehouse Architect",
    title: "How can one pizza land in two cities?",
    intro: `Follow ${customer}’s ${price} receipt from ${restaurant} into a city report. Decide what one row means, then keep a change of address from rewriting yesterday’s sales.`,
    chapters: [
      {
        title: "Facts: what happened?",
        lesson: "A fact table records business events. A measure is a value you can calculate with, like the original amount on a receipt. Define the question before summing: checkout value measures demand, not money kept after refunds. Even a numeric order ID is a label, not a price.",
        everyday: "At closing time the cashier totals the prices, not the ticket numbers. The refund slips answer a different question.",
        example: `${id} is ${status}. It contributes ${price} to original checkout value. If QuickBite keeps only delivered payments and refunds in full, it contributes ${money(status === "Delivered" ? amount : 0)} to retained payments.`,
        code: `SELECT SUM(amount) AS original_value,
       SUM(CASE WHEN status = 'Delivered'
                THEN amount ELSE 0 END) AS retained
FROM fact_orders;`,
        source: ["Microsoft · Fact tables", "https://learn.microsoft.com/en-us/fabric/data-warehouse/dimensional-modeling-fact-tables"],
        quiz: [
          { q: "Which field can you sum for total checkout value?", options: ["Order ID", "Original amount", "Customer ID"], answer: 1, why: "Each amount contributes rupees. Adding identifiers tells you nothing about demand." },
          { q: "A ₹200 checkout is fully refunded. What are original and retained values?", options: ["₹0 and ₹0", "₹200 and ₹200", "₹200 and ₹0"], answer: 2, why: "The purchase still happened. Only the retained payment falls to zero." },
        ],
      },
      {
        title: "Grain: finish the sentence",
        lesson: "Grain means exactly what one row stands for. Say it before choosing columns: one row per order, per item line, or per status event. All three are useful, but an order total repeated at a finer grain is unsafe to sum. Keep measures at the level where they were recorded.",
        everyday: "A receipt has a header, several lines and one grand total. Photocopy it for two cooks and you still owe just one bill.",
        example: `${id} appears as Placed and ${status}. Each update shows ${price}. A sum over updates reports ${money(amount * 2)}. To build the order fact, keep the last update per order using a unique, increasing sequence within each order.`,
        code: `WITH ranked AS (
  SELECT *, ROW_NUMBER() OVER (
    PARTITION BY order_id ORDER BY seq DESC
  ) AS position
  FROM fact_updates
)
SELECT order_id, amount, status
FROM ranked WHERE position = 1;`,
        source: ["Kimball Group · Grain", "https://www.kimballgroup.com/data-warehouse-business-intelligence-resources/kimball-techniques/dimensional-modeling-techniques/grain/"],
        quiz: [
          { q: "One order contains three distinct item lines. How many rows in the line fact?", options: ["3", "1", "4"], answer: 0, why: "Each line earns a row. The header belongs in the order fact." },
          { q: "Two different orders both cost ₹250. Why not SUM(DISTINCT amount)?", options: ["It sums both orders twice", "It keeps just one ₹250", "It drops both orders"], answer: 1, why: "DISTINCT compares prices here, not order identities. The correct total is ₹500." },
        ],
      },
      {
        title: "Dimensions: draw the star",
        lesson: "Dimensions supply the labels you filter and group by. In a star, the central fact links directly to dimensions such as restaurant and customer. Each lookup key should match one row. A snowflake splits a dimension into related tables, trading an extra join for a place to maintain shared details once.",
        everyday: "A shop directory can print the district beside every branch, or print a district code and put the names on another page. The second design needs another lookup.",
        example: `To group ${item} orders by restaurant city, follow the restaurant key to ${restaurant}. In a star, read city there. In a snowflake, follow city_id again. Neither route tells you the customer’s home city.`,
        code: `-- Star
SELECT r.city, SUM(f.amount)
FROM fact_orders f JOIN dim_restaurant r USING (restaurant_id)
GROUP BY r.city;

-- Snowflake
SELECT c.city, SUM(f.amount)
FROM fact_orders f JOIN restaurant r USING (restaurant_id)
JOIN dim_city c ON c.city_id = r.city_id
GROUP BY c.city;`,
        source: ["Microsoft · Star schema and snowflake dimensions", "https://learn.microsoft.com/en-us/power-bi/guidance/star-schema"],
        quiz: [
          { q: "Which path snowflakes the restaurant dimension?", options: ["Order → restaurant with city", "Order → customer with city", "Order → restaurant → city"], answer: 2, why: "The restaurant’s geography now lives one lookup beyond the restaurant." },
          { q: "A restaurant key matches two directory rows. What happens to one order in an inner join?", options: ["Two rows come out", "SQL picks the first", "The order disappears"], answer: 0, why: "A join emits every matching pair. This multiplication is called fanout." },
        ],
      },
      {
        title: "Slowly changing dimensions: which address?",
        lesson: "A slowly changing dimension (SCD) describes how you handle edits. Type 1 overwrites a value, useful for a typo. Type 2 closes one version and adds another with a new warehouse key. The customer ID stays the same. Use the order time to find the right version and save its key on the fact.",
        everyday: "Think of two consecutive rental agreements. The old lease ends as the new one begins. A single night should never be billed to both homes.",
        example: `${customer} lives in ${city} on day 4 and moves at the start of day 5. Include each start but exclude its end. A blank (NULL) end means the version is still open. Check for gaps as well as overlaps.`,
        code: `SELECT f.order_id, d.customer_key
FROM fact_orders f JOIN customer_versions d
  ON f.customer_id = d.customer_id
 AND f.order_day >= d.start_day
 AND (d.end_day IS NULL OR f.order_day < d.end_day);`,
        source: ["Microsoft · Slowly changing dimensions", "https://learn.microsoft.com/en-us/fabric/data-warehouse/dimensional-modeling-dimension-tables"],
        quiz: [
          { q: "A report needs only today’s corrected spelling. Which policy needs no history?", options: ["Type 2", "Type 1", "Join every version"], answer: 1, why: "Overwrite the typo when the old spelling has no reporting value." },
          { q: "Version 8 ends on day 5, version 9 starts on day 5. With exclusive ends, which key gets a day 5 order?", options: ["8", "Both", "9"], answer: 2, why: "5 is not less than 5. Only the new interval contains moving day." },
        ],
      },
      {
        title: "dbt: build and check the model",
        lesson: "A dbt SQL model is a SELECT saved in a file. dbt turns it into a relation such as a view or table. ref names another model and records a dependency so dbt knows the build order. Data tests return failing rows. A clean run of a standard test returns none.",
        everyday: "The builder follows a blueprint, then the inspector checks the result. Following the right construction order doesn’t guarantee every door fits.",
        example: `Build fct_orders from stg_orders, then run dbt build. Test order_id for both unique and not_null. Test customer_key for not_null and relationships to dim_customer, and check uniqueness on the dimension side too. A valid key alone cannot prove ${id} got the right historical city.`,
        code: `-- models/fct_orders.sql
select order_id, customer_key, amount
from {{ ref('stg_orders') }}

-- tests/one_row_per_order.sql (separate file)
select order_id
from {{ ref('fct_orders') }}
group by order_id
having count(*) > 1 or order_id is null`,
        source: ["dbt · Data tests", "https://docs.getdbt.com/docs/build/data-tests"],
        quiz: [
          { q: "How does dbt learn that fct_orders depends on stg_orders?", options: ["ref('stg_orders')", "Alphabetical filenames", "A unique test"], answer: 0, why: "ref resolves the upstream relation and adds an edge to dbt’s dependency graph." },
          { q: "The duplicate-order test returns three IDs. What does that mean?", options: ["Three orders passed", "Three IDs failed the check", "Exactly three extra rows exist"], answer: 1, why: "The query returns one row per failing ID. Each ID could occur more than twice." },
        ],
      },
    ],
    incidents: [
      {
        title: "A tip for every topping",
        story: "The courier dashboard triples one tip after the menu team adds item names.",
        evidence: ["One receipt: ₹60 tip, three item lines", "After joining lines: three rows, each with ₹60"],
        q: "What would preserve the correct total across orders?", options: ["Sum distinct tip values", "Keep the tip in a one-row-per-order report", "Divide every tip by three"], answer: 1,
        why: "The tip belongs to the whole delivery. Different orders can tip equally and have different line counts.",
        fix: "Aggregate lines to order_id before joining them to tips. Compare tip sums before and after the join.",
      },
      {
        title: "The invisible branch",
        story: "A new branch takes its first order. Finance sees the checkout, but the regional report is short ₹400.",
        evidence: ["Order: ₹400, restaurant_id 92", "No 92 in dim_restaurant", "The report uses an inner join"],
        q: "How can you expose the problem without losing the sale?", options: ["Filter out new branches", "Use the nearest branch ID", "Left join from orders and label missing matches"], answer: 2,
        why: "An inner join drops unmatched facts. A left join keeps them with NULL directory fields.",
        fix: "Show Unknown for missing names, load branch 92 and rerun the report. Check for unmatched keys on each load.",
      },
      {
        title: "Last month moved overnight",
        story: `${customer} updates the app profile. Last month’s city report loses ${price} from ${city}, but the national total holds steady.`,
        evidence: [`${id} still appears exactly once`, "The report joins only the current profile", "Archived profiles retain move dates"],
        q: "What restores the checkout geography?", options: ["Look up the version valid at checkout", "Remove duplicate orders", "Join to the newest profile"], answer: 0,
        why: "The row count is right. The report attached a label from the wrong time.",
        fix: "Rebuild version keys from archived intervals using checkout time, not load time. Verify one match per receipt and reconcile both city totals.",
      },
      {
        title: "The green test and the blank key",
        story: "The dbt relationships test passes. Support still finds orders with no customer assignment, although every order requires one.",
        evidence: ["12 NULL customer keys in fct_orders", "All non-NULL keys exist in dim_customer"],
        q: "Which test is missing on the fact key?", options: ["unique", "not_null", "Another relationships test"], answer: 1,
        why: "The standard relationships test ignores NULLs. Repeated customer keys are fine when customers return.",
        fix: "Add not_null alongside relationships, repair the missing assignments upstream and rerun dbt build.",
      },
    ],
    labs: labs(order),
    game: {
      title: "Blueprint inspection",
      rules: "QuickBite is opening a second kitchen. Inspect each drawing before the builders pour concrete. Pick the design that answers the foreman’s question.",
      rounds: [
        { q: "Foundation: one order, two lines, five units. How many rows at order grain?", options: ["5", "2", "1"], answer: 2, why: "Units and lines describe the contents of one order." },
        { q: "Stockroom: which measure tells the chef how many pizzas sold across line items?", options: ["Sum of pizza quantities", "Count of customers", "Average line price"], answer: 0, why: "A single line can hold multiple pizzas. Sum units after filtering for pizza." },
        { q: "Signage: two branches share a name. What joins each order to its branch?", options: ["Brand name", "Unique branch key", "City name"], answer: 1, why: "Branches can share both brand and city. A unique branch key identifies just one." },
        { q: "Floor plan: keep region names in one shared lookup reached via branch. What shape is that?", options: ["Star with region on branch", "One flat fact", "Snowflaked branch"], answer: 2, why: "The branch dimension now leads to another table for region details." },
        { q: "Archive: a late receipt arrives after a move. Which date finds the historical home?", options: ["Checkout date", "Import date", "Report date"], answer: 0, why: "Use the business event time even when the file is late." },
        { q: "Final inspection: a left join returns 103 rows from 100 receipts. Which check locates the fanout?", options: ["Sum prices", "Group by receipt ID and flag counts above one", "Test for NULL prices"], answer: 1, why: "With one input per receipt, every extra match repeats an ID. Three extra rows need not mean three bad IDs." },
      ],
    },
    simulator: simulator(order),
  };
}

function labs({ id, amount, status, city }) {
  const start = `import sqlite3
db = sqlite3.connect(":memory:")`;
  const next = city === "Mumbai" ? "Pune" : "Mumbai";
  return [
    {
      title: "Recover the two receipts",
      task: `Two orders cost ${money(amount)} each. Each has two updates. Compare a raw sum, a distinct-price sum and the sum of the latest rows per order. Then add a third update to ${id}: which total changes?`,
      hint: "Rank rows separately for each order, highest sequence first. Keep rank 1 before adding amounts.",
      code: `${start}
db.execute("CREATE TABLE updates (id TEXT, seq INT, status TEXT, amount INT)")
db.executemany("INSERT INTO updates VALUES (?, ?, ?, ?)", [
    ("${id}", 1, "Placed", ${amount}), ("${id}", 2, "${status}", ${amount}),
    ("B", 1, "Placed", ${amount}), ("B", 2, "Delivered", ${amount}),
])
print(db.execute("SELECT SUM(amount), SUM(DISTINCT amount) FROM updates").fetchone())
print(db.execute("""
    WITH ranked AS (
        SELECT amount, ROW_NUMBER() OVER (
            PARTITION BY id ORDER BY seq DESC
        ) AS pos FROM updates
    )
    SELECT SUM(amount) FROM ranked WHERE pos = 1
""").fetchone()[0])`,
      expected: `(${4 * amount}, ${amount})\n${2 * amount}`,
      check: { q: "A third update repeats the same amount. Which total rises?", options: ["Latest per order", "Raw sum", "Distinct-price sum"], answer: 1, why: "Only the raw sum counts every update. The distinct-price sum stays wrong even though it stays stable." },
    },
    {
      title: "Inspect a crooked star",
      task: "Two orders go in and two joined rows come out. Prove the lookup is still broken. Find both bad orders and count their matching branches.",
      hint: "Start from orders. A left join preserves missing branches. Count the right-hand ID, not COUNT(*), to see zero matches.",
      code: `${start}
db.executescript("""
    CREATE TABLE orders (id TEXT PRIMARY KEY, branch INT);
    INSERT INTO orders VALUES ('A', 7), ('B', 8);
    CREATE TABLE branches (branch INT, name TEXT);
    INSERT INTO branches VALUES (7, 'Central'), (7, 'Centre');
""")
print(db.execute("SELECT COUNT(*) FROM orders JOIN branches USING (branch)").fetchone()[0])
for row in db.execute("""
    SELECT o.id, COUNT(b.branch)
    FROM orders o LEFT JOIN branches b ON o.branch = b.branch
    GROUP BY o.id HAVING COUNT(b.branch) <> 1
    ORDER BY o.id
"""):
    print(*row)`,
      expected: "2\nA 2\nB 0",
      check: { q: "Why did the inner join row count look healthy?", options: ["One extra row offset one lost row", "SQL removed duplicates", "Both branches matched once"], answer: 0, why: "A matched twice and B vanished. A total count hides both mistakes." },
    },
    {
      title: "Bill moving day once",
      task: "Compare inclusive and exclusive end days on the same Type 2 history. Print each order with every city it matches. Find the comparison that assigns each order exactly once.",
      hint: "Keep the start inclusive. NULL is not a future date: explicitly allow an open end.",
      code: `${start}
db.executescript("""
    CREATE TABLE orders (id TEXT, customer INT, day INT);
    INSERT INTO orders VALUES ('A', 42, 4), ('B', 42, 5);
    CREATE TABLE profiles (customer INT, city TEXT, start_day INT, end_day INT);
""")
db.executemany("INSERT INTO profiles VALUES (?, ?, ?, ?)", [
    (42, ${JSON.stringify(city)}, 1, 5), (42, "${next}", 5, None),
])
for op in ("<=", "<"):
    for row in db.execute(f"""
        SELECT o.id, p.city FROM orders o JOIN profiles p
          ON o.customer = p.customer AND o.day >= p.start_day
         AND (p.end_day IS NULL OR o.day {op} p.end_day)
        ORDER BY o.id, p.start_day
    """):
        print(op, *row)`,
      expected: `<= A ${city}\n<= B ${city}\n<= B ${next}\n< A ${city}\n< B ${next}`,
      check: { q: "What happens if you drop the IS NULL alternative and keep only day < end_day?", options: ["B matches twice", "Nothing changes", "B disappears"], answer: 2, why: "Comparing a day to NULL yields unknown, not true. The open profile no longer matches." },
    },
  ];
}

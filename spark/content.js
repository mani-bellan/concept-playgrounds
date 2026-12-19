const docs = "https://spark.apache.org/docs/latest/";

export function create({ id, city, amount, status, count }) {
  const value = amount * count;
  const delivered = status === "Delivered";
  const receipt = `(${JSON.stringify(city)}, ${value}, ${JSON.stringify(status)})`;
  const sample = `# In the PySpark shell, one row per batch
orders = spark.createDataFrame([
    ${receipt},
    ("Delhi", 300, "Delivered"),
    ("Delhi", 200, "Cancelled"),
], ["city", "amount", "status"])`;

  return {
    name: "Spark Factory",
    title: "Can one worker slow down everyone?",
    intro: `QuickBite needs its dinner sales report before the next shift. Follow ${id} through a Spark job, then split a rush of ${city} orders so nobody gets stuck with the whole pile.`,
    chapters: [
      {
        title: "Who does the work?",
        lesson: "Spark can process a table in pieces called partitions. Your program runs on the driver. It plans the work and schedules tasks on executor processes. A stage is a set of tasks that can run in parallel, one per partition. An executor can run several tasks at once if it has enough resources.",
        everyday: "The shift lead hands out trays of tickets. A packer takes one tray at a time, then asks for another. Ten trays need ten trips, not ten packers.",
        example: `${id} represents ${count} order(s) at ₹${amount} each. Store the batch as one row worth ₹${value}. For a million such rows, count() still returns just one number to the driver. collect() would bring every row back. Try these examples in order in a PySpark shell.`,
        code: `${sample}
print(orders.count())  # 3 batch rows`,
        source: ["Apache Spark · Cluster components", docs + "cluster-overview.html"],
        quiz: [
          { q: "Who schedules a task when a slot opens?", options: ["The driver", "The input file", "The previous task"], answer: 0, why: "The driver tracks pending work. Executors run the tasks it sends." },
          { q: "Six equal tasks take a minute each. Two slots are free. Best time without overhead?", options: ["One minute", "Six minutes", "Three minutes"], answer: 2, why: "Two tasks run together in each of three waves." },
        ],
      },
      {
        title: "Draw the recipe before cooking",
        lesson: "A DataFrame is a table with named columns. Transformations like filter and select describe a new table without computing its rows yet. Spark tracks dependencies in a directed acyclic graph (DAG): arrows lead from inputs to outputs without looping back. An action like show asks for a result and can launch one or more jobs.",
        everyday: "Two cooks can use the same prep list. Writing down “slice tomatoes” twice doesn't slice anything, or guarantee that one cook will save slices for the other.",
        example: `Keep only delivered batches, then keep just two columns. Spark can run both steps together on each input partition. ${id} is ${status}, so ${delivered ? "its amount reaches the report" : "the filter removes it"}. explain() shows the plan without printing any sales.`,
        code: `paid = orders.filter("status = 'Delivered'").select("city", "amount")
paid.explain()
paid.show()`,
        source: ["Apache Spark · Lazy evaluation and actions", docs + "rdd-programming-guide.html#rdd-operations"],
        quiz: [
          { q: "Which line asks Spark for actual rows?", options: ["paid.select('city')", "paid.show()", "paid.filter('amount > 0')"], answer: 1, why: "show is an action. The other two return new plans." },
          { q: "Why can filter and select run in one stage here?", options: ["Each uses only the local row", "They always run on the driver", "A DAG allows only one stage"], answer: 0, why: "Neither step needs matching rows from other partitions." },
        ],
      },
      {
        title: "Shuffle the subtotals",
        lesson: "A city can appear in many input files. To make one total per city, Spark typically adds amounts locally first, then moves matching subtotals to the same destination partition. That redistribution is a shuffle. It separates stages and can cost network traffic, disk writes and reads.",
        everyday: "Four tills each sell 100 pizzas. To reconcile sales, the manager needs four till totals, not a courier carrying 400 paper slips.",
        example: "Look for Exchange in the physical plan. With unpartitioned input, expect a partial sum before the exchange and a final sum after it. Shuffle partitions are buckets of work, not dedicated machines. Spark may combine small buckets at runtime.",
        code: `sales = paid.groupBy("city").sum("amount")
sales.explain("formatted")
sales.show()`,
        source: ["Apache Spark · Shuffle operations", docs + "rdd-programming-guide.html#shuffle-operations"],
        quiz: [
          { q: "One city appears in three files. Each file produces a local sum. What remains?", options: ["Keep the largest sum", "Average the sums", "Add the three sums"], answer: 2, why: "Each subtotal covers different sales. The final aggregation needs all three." },
          { q: "Which step usually redistributes an unsorted, randomly split table?", options: ["Drop a column", "Group by city and sum", "Filter cancelled rows"], answer: 1, why: "A city total needs contributions across partitions. The other operations can run locally." },
        ],
      },
      {
        title: "Find the last tray",
        lesson: "Skew means work is uneven. A stage waits for its last required task. If one city dominates a shuffle of raw rows, adding empty buckets won't split that city. First compare task sizes and durations. For a hot key, try splitting it into numbered groups (salting), then combine the partial results correctly.",
        everyday: "One lane handles all pizza boxes. Opening more lanes for salads won't help. Give pizza packers separate numbered trays, then add their counts at closing time.",
        example: "Here an existing partition number supplies the extra label. This helps only if the hot rows start in different partitions. A plain sum already combines locally, so this extra grouping may cost more than it saves. Use the simulator to try splitting raw rows instead.",
        code: `from pyspark.sql import functions as F
tagged = paid.withColumn("tray", F.spark_partition_id() % 4)
parts = tagged.groupBy("city", "tray").agg(F.sum("amount").alias("subtotal"))
parts.groupBy("city").sum("subtotal").show()`,
        source: ["Apache Spark · Splitting skewed join partitions", docs + "sql-performance-tuning.html#optimizing-skew-join"],
        quiz: [
          { q: "Tasks read 4, 4, 4 and 88 MB at the same speed. Which sets the finish time if all start together?", options: ["The 88 MB task", "The median task", "The first scheduled task"], answer: 0, why: "Other slots can sit idle while one large partition finishes." },
          { q: "After splitting a city into four trays, how do you get its average ticket value?", options: ["Average the four averages", "Divide the combined sum by the combined count", "Divide the largest sum by four"], answer: 1, why: "Tray sizes can differ. Each ticket must carry equal weight." },
        ],
      },
      {
        title: "Send a lookup, save a result",
        lesson: "A join matches rows on a key. Instead of shuffling both sides, Spark can broadcast a small lookup to executors. Caching solves a different problem: keeping computed partitions for later actions. The cache fills as actions compute them. Release it when done so other jobs have room.",
        everyday: "Give each counter a copy of a short delivery-zone list. If several teams need the same labelled boxes, save them on a shelf instead of labelling another set from scratch.",
        example: "Label every paid batch with its dispatch desk. A left join preserves unmatched sales. Check for one lookup row per city or the join can multiply sales. The toy report barely needs caching; try it to see where reuse begins.",
        code: `desks = spark.createDataFrame([("Delhi", "North")], ["city", "desk"])
report = paid.join(F.broadcast(desks), "city", "left").cache()
print(report.count())  # populate the cache
report.groupBy("desk").sum("amount").show()
report.unpersist()`,
        source: ["Apache Spark · Caching and join strategies", docs + "sql-performance-tuning.html"],
        quiz: [
          { q: "Which is a good broadcast candidate for a large orders table?", options: ["All historical orders", "A table too large for one executor", "A verified tiny city directory"], answer: 2, why: "The directory must fit comfortably wherever Spark builds and uses a copy." },
          { q: "When is caching worth testing?", options: ["Several actions reuse expensive preparation", "Once after the last action", "Every time you rename a column"], answer: 0, why: "Reuse can save computation, but storing partitions takes time and space." },
        ],
      },
    ],
    incidents: [
      {
        title: "The export that took down the driver",
        story: "The daily CSV export worked on a small sample. At dinner the application stopped just before writing the file.",
        evidence: ["Last line: rows = orders.collect()", "Result size exceeds spark.driver.maxResultSize", "Executor tasks completed normally"],
        q: "How should the team export every row?", options: ["Cache the whole table", "Write distributed CSV files", "Use take(100)"], answer: 1,
        why: "collect sends every row to one process. Caching doesn't shrink the result, and taking a sample loses orders.",
        fix: `Use orders.write.option("header", True).csv("exports/shift_42") on shared storage with a fresh path. Read the directory back and compare row counts.`,
      },
      {
        title: "One scanner stays busy",
        story: `The raw ticket audit repartitions by city before checking each ticket. ${city} has a festival tonight.`,
        evidence: ["Median task: 2 s and 8 MB", "Last task: 195 s and 780 MB", "Checks use only the individual ticket"],
        q: "What should change first?", options: ["Remove the unnecessary city shuffle", "Buy more slots for the same task", "Broadcast all tickets"], answer: 0,
        why: "The slow task has far more rows, not a worse processing rate. These independent checks don't need a city group.",
        fix: "Run the checks on the balanced input files. Confirm the Exchange disappeared from the plan and compare the longest task with the median again.",
      },
      {
        title: "The extra sale",
        story: "A left join to the desk directory changed the sales total. No order IDs were missing.",
        evidence: ["Before join: 600 unique tickets, 600 rows", "After join: 600 unique tickets, 601 rows", "One ticket matches both the old and new desk"],
        q: "How do you assign only the current desk?", options: ["Broadcast the directory", "Sum distinct amounts", "Filter to current desks and verify key uniqueness"], answer: 2,
        why: "A join emits one row per match. Broadcast changes how matches are found, not how many there are. Separate tickets can have the same price.",
        fix: `Filter the directory on its current flag. Check that current.groupBy("city").count().filter("count > 1") is empty, then compare joined totals with the original.`,
      },
      {
        title: "Three reports, three long scans",
        story: "Dispatch, finance and support run different summaries of the same cleaned table in one application.",
        evidence: ["Each action repeats a 90 s parse", "Cleaned rows fit in the available cache", "Only the final summaries are cached"],
        q: "Where would you test a cache?", options: ["After each summary is printed", "On the shared cleaned table", "Only on the tiny desk directory"], answer: 1,
        why: "The shared work ends where the reports branch. Caching separate outputs misses that reuse.",
        fix: "Call clean.cache() before the reports, run all three, then clean.unpersist(). Check later plans for InMemoryTableScan and compare total elapsed time including the first action.",
      },
    ],
    labs: [
      {
        title: "Catch a lazy filter",
        task: "Model a lazy plan with a Python generator. Print how many rows it inspected before and after asking for delivered sales. Change the receipt status and predict which numbers move.",
        hint: "Append to a list inside the predicate. Creating a generator doesn't call the predicate yet.",
        code: `rows = [${receipt}, ("Delhi", 300, "Delivered")]
seen = []

def paid(row):
    seen.append(row)
    return row[2] == "Delivered"

amounts = (row[1] for row in rows if paid(row))
print("Before:", len(seen))
print("Sales:", sum(amounts))
print("After:", len(seen))`,
        expected: `Before: 0\nSales: ${300 + (delivered ? value : 0)}\nAfter: 2`,
        check: { q: "What makes Python inspect both rows?", options: ["Defining paid", "Building the generator", "Consuming it with sum"], answer: 2, why: "sum asks for every result. Unlike a reusable Spark plan, this Python generator is exhausted afterward." },
      },
      {
        title: "Ship fewer numbers",
        task: "Model two partitions of delivered sales. Compute one subtotal per city per partition, count the subtotals sent, then merge them. Try moving one sale to a third partition.",
        hint: "Start a new Counter inside the loop. Counter.update adds incoming counts rather than replacing them.",
        code: `from collections import Counter

trays = [[("A", 100), ("A", 200), ("B", 50)],
         [("A", 300), ("B", 80), ("B", 70)]]
totals = Counter()
sent = 0
for tray in trays:
    local = Counter()
    for city, amount in tray:
        local[city] += amount
    sent += len(local)
    totals.update(local)
print("Sent:", sent)
print("A:", totals["A"], "B:", totals["B"])`,
        expected: "Sent: 4\nA: 600 B: 200",
        check: { q: "Why send four subtotals instead of two?", options: ["Each tray sees both cities", "One per worker core", "Every amount travels twice"], answer: 0, why: "Each tray can combine only its own sales. The final merge brings matching cities together." },
      },
      {
        title: "Time the last task",
        task: "Schedule four tasks in order. Give each to the first available slot. Compare two and four slots, then replace the tasks with four equal pieces of the same total size.",
        hint: "The smallest finish time is when the next slot becomes free. The largest tells you when the entire stage ends.",
        code: `def finish(tasks, slots):
    free = [0] * slots
    for seconds in tasks:
        i = free.index(min(free))
        free[i] += seconds
    return max(free)

for tasks in ([9, 1, 1, 1], [3, 3, 3, 3]):
    print("2 slots:", finish(tasks, 2), "4 slots:", finish(tasks, 4))`,
        expected: "2 slots: 9 4 slots: 9\n2 slots: 6 4 slots: 3",
        check: { q: "Why don't four slots beat nine seconds in the first run?", options: ["The scheduler runs all tasks serially", "One task needs nine seconds on its own", "Extra slots increase the input size"], answer: 1, why: "A running task can't lend half its partition to an idle slot. Split the work before scheduling." },
      },
    ],
    game: {
      title: "Dinner shift dispatcher",
      rules: "You're running the factory for one shift. Pick one move at each handoff to get an accurate sales report out before closing.",
      rounds: [
        { q: "5 pm · You need a peek at five of a million tickets. What do you send to the driver?", options: ["collect() then slice", "show(5) output", "Every partition"], answer: 1, why: "show limits the preview instead of returning a million rows." },
        { q: "6 pm · Only paid tickets need an expensive routing check. What comes first?", options: ["Filter to delivered rows", "Check every ticket", "Sort by amount"], answer: 0, why: "Discard irrelevant tickets before doing work on them." },
        { q: "7 pm · Four slots, eight equal trays, two minutes each. Earliest finish?", options: ["16 minutes", "2 minutes", "4 minutes"], answer: 2, why: "Two waves of four trays take four minutes without overhead." },
        { q: "8 pm · One city has 90% of tickets. Which key spreads independent checks across trays?", options: ["City", "A well-distributed ticket ID", "The shift date"], answer: 1, why: "Ticket IDs can vary within a city and a shift. Keep the original city for reporting." },
        { q: "9 pm · A tiny desk list lacks a new city. Which join keeps every paid ticket?", options: ["Inner join", "Left join with desks on the left", "Left join with tickets on the left"], answer: 2, why: "The left side survives even without a match. Flag missing desks for review." },
        { q: "10 pm · All reports are saved. What frees their shared cached table?", options: ["unpersist()", "count()", "Another cache()"], answer: 0, why: "unpersist releases cached partitions without deleting the source files." },
      ],
    },
    simulator: {
      title: "Route the dinner rush",
      goal: "Check delivered batches in at most 4 seconds and shuffle at most 16 rows. Each worker runs one task at a time, one second per incoming row. Only the checking stage is timed.",
      controls: [
        ["Filter deliveries", "After shuffle", "Before shuffle"],
        [`${city} trays`, "1", "2", "4"],
        ["Shuffle partitions", "2", "4", "8"],
        ["Workers", "2", "3", "4"],
      ],
      run([early, split, buckets, extra]) {
        const trays = 2 ** split;
        const partitions = 2 ** (buckets + 1);
        const loads = Array(partitions).fill(0);
        // City codes 4–7 each have one delivered and one cancelled batch.
        for (let i = 0; i < 24; i++) {
          const valid = i === 0 ? delivered : i < 12 || (i >= 16 && i < 20);
          if (early && !valid) continue;
          const key = i < 16 ? i % trays : 4 + i % 4;
          loads[key % partitions]++;
        }
        const workers = Array.from({ length: extra + 2 }, () => ({ time: 0, tasks: [] }));
        loads.forEach((size, p) => {
          const next = workers.reduce((a, b) => a.time <= b.time ? a : b);
          next.tasks.push(`P${p}:${size}`);
          next.time += size;
        });
        const seconds = Math.max(...workers.map(w => w.time));
        const shuffled = loads.reduce((sum, n) => sum + n, 0);
        const largest = Math.max(...loads);
        const ok = seconds <= 4 && shuffled <= 16;
        return {
          headers: ["Worker", "Partition : rows", "Time"],
          rows: workers.map((w, i) => [i + 1, w.tasks.join(", ") || "Idle", `${w.time} s`]),
          bars: workers.map(w => w.time / seconds),
          stats: [["Shuffled", `${shuffled} rows`], ["Peak / mean rows", `${(largest * partitions / shuffled).toFixed(2)}×`], ["Finish", `${seconds} s`], ["Sales", `₹${1500 + (delivered ? value : 0)}`]],
          steps: [
            ["Scan", `24 batches: 16 from ${city}, including ${id} (${count} × ₹${amount}, ${status}). Four other cities have two each. Other batches cost ₹100 each.`],
            ["Filter", `Eight batches besides yours were cancelled. ${early ? "Drop non-deliveries now." : "Keep everything until after routing."} ${shuffled} rows enter the shuffle.`],
            ["Route", `Number ${city} tickets 0–15. Ticket number modulo ${trays} gives a tray key. Other cities use keys 4–7. Key modulo ${partitions} gives the partition. Sizes: ${loads.join(", ")}.`],
            ["Schedule", `Assign partitions in order to the first free worker. Peak size is ${largest} rows versus ${(shuffled / partitions).toFixed(2)} on average. Empty tasks cost nothing in this model.`],
            ["Close", `${seconds} seconds until all checks finish. Only delivered sales count: ₹1,500 from other batches plus ₹${delivered ? value : 0} from ${id}. Real Spark also spends time on scheduling, transfers and I/O.`],
          ],
          ok,
          feedback: !early ? "Non-deliveries still take up shuffle space and checking time. Can you discard them sooner?"
            : trays < 4 ? `Too many ${city} tickets share a tray. Split independent checks across more keys.`
            : partitions < 4 ? "Several trays still land in each partition. Give them more destinations."
            : !ok ? "Check the worker totals. Even balanced trays wait in line without enough slots."
            : "On time and within the shuffle budget. Try changing the partition count and compare peak size with finish time.",
          code: `# PySpark shell: reproduce partition sizes and sales, not simulated times
def ticket(i):
    key = i % ${trays} if i < 16 else 4 + i % 4
    paid = ${delivered ? "True" : "False"} if i == 0 else (i < 12 or 16 <= i < 20)
    return key, (paid, ${value} if i == 0 else 100)

rows = spark.sparkContext.parallelize(range(24), 3).map(ticket)
def delivered(row):
    return row[1][0]

${early ? "rows = rows.filter(delivered)\n" : ""}routed = rows.partitionBy(${partitions}, lambda key: key).cache()
print(routed.mapPartitions(lambda it: [sum(1 for _ in it)]).collect())
print(routed${early ? "" : ".filter(delivered)"}.values().map(lambda v: v[1]).sum())
routed.unpersist()`,
        };
      },
    },
  };
}

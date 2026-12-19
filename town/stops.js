export const stops = [
  [
    "db",
    "Pizza Palace",
    "Transactions",
    "When Priya pays for pizza, the kitchen needs an order and she needs a receipt. Can one survive without the other?",
    "transactions/",
  ],
  [
    "cdc",
    "Photo Studio",
    "CDC",
    "Change data capture (CDC) reads the database’s change log. The studio takes a picture of each edit. What if the pictures arrive out of order?",
    "cdc/",
  ],
  [
    "kafka",
    "Post Office",
    "Kafka",
    "Kafka keeps a numbered log. The kitchen and the courier each need every update, even if one takes a break.",
    "kafka/#sandbox",
  ],
  [
    "spark",
    "Factory",
    "Spark",
    "Spark splits the work across workers. A shuffle moves orders between them to group matching records. A busy city can leave one worker doing almost everything.",
    "spark/",
  ],
  [
    "storage",
    "Warehouse",
    "Table formats",
    "A table format tracks which files belong to each version. A refund changes an order, but yesterday’s report still needs the old version.",
    "table-formats/#sandbox/playground",
  ],
  [
    "catalog",
    "Library",
    "Catalogs",
    "A catalog maps a table name to its current metadata. Two writers start from the same edition. Can they both publish without losing an update?",
    "lake-library/#room/desk/write",
  ],
  [
    "model",
    "Build Site",
    "Data modeling",
    "A sales fact records a purchase. Dimensions describe who bought it and where. Joining them at the wrong level can multiply the bill.",
    "modeling/",
  ],
  [
    "scheduler",
    "Clock Tower",
    "Orchestration",
    "The clock tower schedules jobs. A dependency means one job needs another’s output before it can start.",
    "orchestration/",
  ],
  [
    "quality",
    "Detective HQ",
    "Data quality",
    "A pipeline can finish successfully and still deliver bad numbers. Compare what left the shop with what reached the report.",
    "quality/",
  ],
  [
    "metrics",
    "Courthouse",
    "Metrics",
    "Finance wants net sales. A shared metric definition tells every dashboard how to treat cancellations, refunds and repeated messages.",
    "metric-court/#build",
  ],
  [
    "ontology",
    "Observatory",
    "Ontology",
    "An ontology describes things and their relationships. A reasoner can use a rule to discover a connection nobody wrote down.",
    "ontology/#sandbox",
  ],
  [
    "ai",
    "Robot Lab",
    "Vector search",
    "Retrieval-augmented generation (RAG) looks up evidence before answering. Try a tiny search engine that represents words as numbers and quotes the result.",
    "ai/",
  ],
].map(([id, name, tech, intro, url], index) => ({
  id,
  name,
  tech,
  intro,
  url,
  index,
  x: index >= 4 && index < 8 ? 7 - index : index % 4,
  y: Math.floor(index / 4),
}));

export const order = {
  id: "QB-1042",
  customer: "Priya",
  city: "Chennai",
  amount: 500,
  status: "Delivered",
  item: "Margherita",
  restaurant: "Pizza Palace",
};

export const connectedLabs = {
  kafka: {
    goal: "Give both apps the whole log. Then bring the courier back online.",
    controls: [
      ["Consumer groups", "Share one group", "Separate groups"],
      ["Courier", "Paused", "Online"],
    ],
    run({ id, status }, separate, online) {
      const log = ["Placed", status];
      return {
        headers: ["Partition 0", "Kitchen", "Courier"],
        rows: log.map((event, i) => [
          `${id} · ${i}: ${event}`,
          separate || !i ? "Read" : "Other consumer",
          !separate && !i ? "Other consumer" : online ? "Read" : "Waiting",
        ]),
        note: "This topic has two partitions. In one group, the kitchen owns partition 0 and the courier owns partition 1. Paused members keep their assignments here.",
        ok: separate && online,
        feedback: !separate
          ? "One group divides the partitions. Only the kitchen reads this order."
          : !online
            ? "Both have a subscription. The courier is two messages behind."
            : "Each group keeps its own position. The courier caught up without asking the kitchen to replay.",
        code: `kitchen = KafkaConsumer('orders', group_id='kitchen')\ncourier = KafkaConsumer('orders', group_id='${separate ? "courier" : "kitchen"}')${online ? "" : "\ncourier.pause(*courier.assignment())  # after assignment"}`,
      };
    },
  },
  storage: {
    goal: "Keep both versions readable. Show the latest status exactly once.",
    controls: [
      ["Old file A", "Overwrite", "Keep unchanged"],
      ["Current snapshot", "A + B", "B only"],
    ],
    run({ id, status }, keep, replace) {
      const a = keep ? "Placed" : status;
      return {
        headers: ["Snapshot", "Files", id],
        rows: [
          ["Yesterday", "A", a],
          [
            "Today",
            replace ? "B" : "A + B",
            replace ? status : `${a}, ${status}`,
          ],
        ],
        ok: keep && replace,
        feedback: !keep
          ? "Overwriting A changes history. Yesterday must still say Placed."
          : !replace
            ? "Reading both files returns two versions of one order."
            : "Both files stay on disk. Each snapshot points to just the file it needs.",
        code: `# Simplified snapshot manifests\nyesterday = ['A.parquet']\ntoday = ${replace ? "['B.parquet']" : "['A.parquet', 'B.parquet']"}`,
      };
    },
  },
  catalog: {
    goal: "Writer A published Priya’s order after writer B read version 1. Publish B’s unrelated order too, without losing A.",
    controls: [
      ["Writer B", "Blind publish", "Check version"],
      ["On conflict", "Stop", "Reload and retry"],
    ],
    run({ id }, check, retry) {
      const ok = check && retry;
      return {
        headers: ["Catalog pointer", "Orders added since v1"],
        rows: [
          ["After A · v2", id],
          [
            `After B · ${check && !retry ? "v2" : "v3"}`,
            !check ? "QB-1043" : ok ? `${id}, QB-1043` : id,
          ],
        ],
        ok,
        feedback: !check
          ? "B replaced the pointer using stale metadata. A’s file is no longer visible."
          : !retry
            ? "The catalog rejected B’s stale version. How can B build on A’s work?"
            : "B reloaded v2 and added its file. Checking the expected version protects both writes.",
        code: !check
          ? "catalog.set(pointer_B)"
          : `# Pseudocode\nif not catalog.swap(expected=1, new=pointer_B):\n    ${retry ? "retry_append(catalog.latest(), file_B)" : "raise Conflict"}`,
      };
    },
  },
  metrics: {
    goal: "A feed repeats Priya’s latest row twice. Compute net sales for any status, counting each order once.",
    controls: [
      ["Grain", "Every message", "One per order"],
      ["Include", "All statuses", "Delivered only"],
    ],
    run({ id, amount, status }, unique, delivered) {
      const n = unique ? 1 : 2;
      const total = delivered && status !== "Delivered" ? 0 : n * amount;
      return {
        headers: ["Order", "Rows after grouping", "Net sales"],
        rows: [[`${id} · ${status}`, n, `₹${total}`]],
        ok: unique && delivered,
        feedback: !unique
          ? "A repeated delivery is not another sale."
          : !delivered
            ? "Would this still work if Priya cancelled?"
            : "The rule handles duplicate messages and excludes cancelled or fully refunded orders.",
        code: `SELECT COALESCE(SUM(amount), 0) FROM ${unique ? "(SELECT DISTINCT order_id, status, amount FROM feed) AS orders" : "feed"}${delivered ? "\nWHERE status = 'Delivered'" : ""};`,
      };
    },
  },
  ontology: {
    goal: "Infer where Priya ordered from. Match the same order on both sides of the rule.",
    controls: [
      ["First relation", "Lives in", "Placed"],
      ["Second relation", "Delivered to", "Sold by"],
    ],
    run({ customer, city, id, restaurant }, placed, sold) {
      const middle = placed ? id : city;
      const end = sold ? restaurant : city;
      return {
        headers: ["Subject", "Relation", "Object"],
        rows: [
          [customer, placed ? "placed" : "lives in", middle],
          [id, sold ? "sold by" : "delivered to", end],
        ],
        ok: placed && sold,
        feedback: !placed
          ? "A city is not the order ID. The two facts do not form a chain."
          : !sold
            ? "You found the delivery city. Which fact identifies the seller?"
            : `Inferred: ${customer} ordered from ${restaurant}. Both facts share ${id}.`,
        code: `# Rule\nplaced(person, order) AND soldBy(order, shop)\n  => orderedFrom(person, shop)`,
      };
    },
  },
};

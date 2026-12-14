// Every piece of copy comes in pairs: [story, real]. The Story / Real names switch picks one.
import { META, metadataLocation, twoWriters, requestPass, openFile, folder, annex, PASS_SECONDS } from "./catalog.js";

export const ORDER = ["stacks", "desk", "reading", "vault", "annex", "map"];

export const rooms = {
  stacks: {
    name: ["The stacks", "Object storage"], sub: ["loose pages, no librarian", "Parquet files in S3"],
    plain: "A data lake is a huge pile of files in cloud storage. On their own, the files don’t know which table they belong to.",
    quote: "Twelve thousand pages and not one knows which book it’s from. Without me, “where is orders?” means guessing at folder names.",
  },
  desk: {
    name: ["Front desk", "Table lookup"], sub: ["where every book is found", "name → current metadata"],
    plain: "The catalog keeps one entry per table. Each entry points to the file that describes the table’s current version.",
    quote: "Every book has one card, and every card names exactly one current edition. Change the card and you’ve changed the book.",
  },
  reading: {
    name: ["Reading room", "Query engines"], sub: ["many readers, one question", "Iceberg REST protocol"],
    plain: "Different tools, like Spark, Trino, and DuckDB, can share the same tables because they all ask the catalog in the same way.",
    quote: "They all speak different dialects. Here, they all ask me the same question the same way.",
  },
  vault: {
    name: ["The vault", "Access control"], sub: ["who may borrow what", "grants, temp keys"],
    plain: "The catalog decides who may read each table, and hands out short-lived keys that open only that table’s files.",
    quote: "Nobody gets the master keys. Passes are for one shelf and last fifteen minutes.",
  },
  annex: {
    name: ["The annex", "Branches & tags"], sub: ["try changes safely", "Iceberg refs, Nessie"],
    plain: "You can branch a table without copying it, test changes on the branch, and merge them back when they’re right.",
    quote: "Borrow a branch, scribble all you like, and bring it back when it’s clean.",
  },
  map: {
    name: ["Map room", "Which catalog?"], sub: ["which librarian to hire", "Polaris, Unity, and more"],
    plain: "There are several catalogs to choose from. Apache Polaris and Unity Catalog are the two big open ones, and they differ in what they look after.",
    quote: "Every one of them would like my job. Come and read their references.",
  },
};

export const legend = [
  ["Librarian", "the catalog"], ["Book", "a table"], ["Loose pages", "data files in S3"],
  ["Card in a drawer", "a table’s entry"], ["Edition", "a version (metadata file)"], ["Stamped pass", "a temporary key"],
];

/* ---------- The Stacks ---------- */
export const stacksCopy = {
  question: ["The orders book is somewhere on this shelf. How many of these pages belong to it right now?", "This is a listing of s3://lake/sales/orders/data/. How many of these files are in the table right now?"],
  options: [6, 5, 4],
  answer: 4,
  kinds: {
    current: ["in edition 42: part of the book", "listed by 00042-9f1c.metadata.json"],
    old: ["only in edition 41: kept for looking back", "only in 00041: kept for time travel"],
    orphan: ["never handed in: a writer crashed halfway", "orphan: written, never committed"],
  },
  reveal: ["Ask the librarian", "Load the table through the catalog"],
  after: [
    "A folder holds old pages and half-finished ones too. Only the card in my drawer says which pages make up the book today.",
    "Listing the prefix returns six files; the current metadata lists four. Readers must start from the catalog, never from a directory listing.",
  ],
};

/* ---------- The Front desk ---------- */
const w = twoWriters(); // { base: 42, flink: ok→43, spark: 409, retryBase: 43, retry: ok→44 }
export const writers = w;

export const labels = {
  librarian: ["Librarian", "Catalog"],
  drawer: ["SALES", "ns sales"],
  spark: ["Spark", "Spark"], sparkSub: ["a query engine", "REST client"],
  flink: ["Flink", "Flink"], flinkSub: ["a streaming engine", "streaming writer"],
  pass: [["READ PASS", "orders shelf only", "good for 15 min"], ["S3 CREDENTIALS", "sales/orders/*", "expires in 900 s"]],
  pointer: ["Orders: current edition", "sales.orders → metadata"],
  slip: ["EDIT SLIP", "COMMIT"], flinkWhat: ["new orders", "append"], sparkWhat: ["refund fixes", "row-level update"],
};

export const card = {
  head: [["Orders", "drawer: Sales"], ["sales.orders", "namespace: sales"]],
  rows: [
    ["fmt", ["Kind of book", "Iceberg table"], ["Format", "Iceberg v2"]],
    ["cur", ["Current edition", (v) => `no. ${v}`], ["Current", (v) => `${META[v]}.metadata.json`]],
    ["prev", ["Older edition", (v) => `no. ${v - 1}, kept`], ["Previous", (v) => `${META[v - 1]}.metadata.json`]],
    ["acl", ["May borrow", "etl-spark, bi-trino"], ["Read grants", "etl-spark, bi-trino"]],
    ["loc", ["Shelf", "sales / orders"], ["Location", "s3://lake/sales/orders/"]],
  ],
};

const k = (s) => `<span class="k">${s}</span>`;
const c = (s) => `<span class="c">${s}</span>`;

export const scenes = {
  read: {
    tab: "1. Reading a table",
    plain: "A catalog is the list of every table in your data lake. When a program wants a table, it asks the catalog where the table is and whether it may read it.",
    steps: [
      {
        story: "Spark walks up and asks for the orders book. Spark is a query engine: a program that reads tables to answer questions.",
        real: "Spark calls the catalog’s loadTable endpoint for sales.orders and asks for vended credentials.",
        guess: ["Guess: will the librarian give Spark the key to the whole building?", "Guess: does Spark get long-lived bucket credentials?"],
        bubble: "orders, please", cur: 42,
        slip: `${k("GET")} /v1/lake/namespaces/sales/tables/orders\n${k("X-Iceberg-Access-Delegation")}: vended-credentials\n${c('# "lake" is the prefix from GET /v1/config')}`,
      },
      {
        story: "The librarian opens the SALES drawer and finds the card for orders. It says the current edition is number 42.",
        real: "The catalog resolves sales.orders and returns its current metadata location.",
        drawer: true, hl: "cur", cur: 42,
        slip: `${c("// 200 OK")}\n${k('"metadata-location"')}:\n  "${metadataLocation(42)}"`,
      },
      {
        story: "Next, Spark’s library card. Spark may borrow orders. Anyone not on the list is turned away.",
        real: "The catalog checks that principal etl-spark holds a read privilege on sales.orders.",
        drawer: true, hl: "acl", cur: 42,
        slip: `${c("# checked inside the catalog, no extra call")}\nprincipal ${k("etl-spark")}: TABLE_READ_DATA on sales.orders\n${c("# Polaris calls it TABLE_READ_DATA; Unity Catalog calls it SELECT")}`,
      },
      {
        story: "Thunk. A pass that opens only the orders shelf, for fifteen minutes.",
        real: "The catalog vends temporary S3 credentials scoped to the table’s location, valid for 15 minutes.",
        guess: ["Answer: no. Spark only gets a short pass for this one shelf.", "Answer: no. Short-lived, table-scoped credentials only."],
        bubble: "thank you", pass: true, stamp: true, cur: 42,
        slip: `${k('"config"')}: {\n  "s3.access-key-id": "ASIA…",\n  "s3.secret-access-key": "…",\n  "s3.session-token": "IQoJ…"\n}`,
      },
      {
        story: "Spark goes to the shelves and reads only the pages edition 42 lists. The librarian never carries pages.",
        real: "Spark reads the data files listed in that metadata straight from S3. The catalog never serves data.",
        pass: true, walk: true, cur: 42,
        slip: `${c("# no catalog involved from here:")}\nGET s3://lake/sales/orders/data/…parquet\n${c("# signed with the vended credentials")}`,
      },
    ],
  },
  write: {
    tab: "2. Two writers at once",
    plain: "When two programs change the same table at once, the catalog accepts one and sends the other back to try again. No change is silently lost.",
    steps: [
      {
        story: `Two patrons arrive together. Flink brings new orders, Spark brings refund fixes. Both started from edition ${w.base}, and both already put their new pages on the shelves.`,
        real: `Flink and Spark each write new data files to S3. Both loaded sales.orders at metadata ${META[w.base]} and build their commit on that snapshot.`,
        guess: ["Guess: if both hand in edits at the same moment, does one quietly get lost?", "Guess: can two concurrent commits both blindly succeed?"],
        cur: w.base, baseR: w.base, hl: "cur",
        slip: `${c("# each writer loaded the table first")}\nmetadata ${META[w.base]}, snapshot ${k("5038…")} on branch main\n${c("# then wrote its own data files to S3")}`,
      },
      {
        story: `Both slips say “based on edition ${w.base}”. The librarian takes Flink’s first. One at a time, always.`,
        real: "Both POST a commit. Each carries a requirement: branch main must still point at the snapshot it read.",
        cur: w.base, baseR: w.base,
        slip: `${k("POST")} /v1/lake/namespaces/sales/tables/orders\n{ ${k('"requirements"')}: [{ "type": "assert-ref-snapshot-id",\n    "ref": "main", "snapshot-id": 5038… }],\n  ${k('"updates"')}: [ add-snapshot, set-snapshot-ref ] }`,
      },
      {
        story: `The card still says ${w.base}, matching Flink’s slip. Thunk: ACCEPTED. The librarian rewrites the card to edition ${w.flink.version}.`,
        real: `The requirement holds, so the catalog swaps the table’s pointer to new metadata ${META[w.flink.version]} in one atomic step.`,
        cur: w.flink.version, baseR: w.base, stampL: w.flink.status, hl: "cur",
        slip: `${c(`// ${w.flink.status} OK`)}\n${k('"metadata-location"')}:\n  "${metadataLocation(w.flink.version)}"`,
      },
      {
        story: `Spark’s slip says “based on ${w.base}”, but the card now says ${w.spark.current}. Thunk: RETRY. Nothing Flink added is overwritten.`,
        real: "Spark’s requirement fails because main has moved, so the catalog rejects the commit and changes nothing.",
        guess: ["Answer: no. The late edit is sent back, never silently dropped.", `Answer: no. The second commit gets a ${w.spark.status} and must retry.`],
        cur: w.spark.current, baseR: w.base, stampL: w.flink.status, stampR: w.spark.status,
        slip: `${c(`// ${w.spark.status} Conflict`)}\n{ "error": { "type": ${k('"CommitFailedException"')},\n  "message": "Requirement failed: branch main has changed…" } }`,
      },
      {
        story: `Spark reads edition ${w.retryBase}, checks its refund fixes still make sense, and hands in a fresh slip. ACCEPTED: edition ${w.retry.version}.`,
        real: `Spark refreshes to ${META[w.retryBase]}, re-applies its change on top (reusing its data files), checks for conflicts, and commits again. The pointer moves to ${META[w.retry.version]}.`,
        cur: w.retry.version, baseR: w.retryBase, stampL: w.flink.status, stampR: w.retry.status, hl: "cur",
        slip: `${c("# retry: same changes, new base")}\n"snapshot-id": ${k("7741…")}  ${c("// Flink’s snapshot")}\n${c(`// ${w.retry.status} OK → ${META[w.retry.version]}.metadata.json`)}`,
      },
    ],
    note: "In real Iceberg the retry can still fail: if Flink’s new rows clash with the rows Spark is updating, Spark’s conflict check rejects the commit instead of landing it.",
  },
};

/* ---------- The Map room ---------- */
export const catalogs = {
  asOf: "December 2026",
  intro: [
    "Two librarians have applied for your library. Both speak the same language at the desk, so any engine can talk to either one. They differ in what else they’ll look after.",
    "Apache Polaris and Unity Catalog both implement the Iceberg REST catalog API and vend short-lived storage credentials. They differ in scope, access model, and where they live.",
  ],
  people: [
    { id: "polaris", name: "Apache Polaris", nick: ["the Iceberg specialist", "Iceberg REST catalog"] },
    { id: "unity", name: "Unity Catalog", nick: ["the everything archivist", "multi-format catalog for data and AI"] },
  ],
  rows: [
    { label: ["Who employs them", "Project home"],
      polaris: ["An independent foundation. Snowflake started it, and the Apache Software Foundation now runs it.", "Apache Software Foundation top-level project since February 2026 (started by Snowflake in 2024)."],
      unity: ["An independent foundation. Databricks started it and gave it away; Databricks also runs a bigger paid version.", "LF AI & Data Foundation, Sandbox stage (open-sourced by Databricks in June 2024). Unity Catalog in Databricks is the managed version with more features."] },
    { label: ["What they look after", "What it catalogs"],
      polaris: ["Iceberg books. Other kinds of books are accepted on trial, without the usual care.", "Iceberg tables and views. Other formats such as Delta register as generic tables (beta), with no commit coordination or credential vending."],
      unity: ["Delta and Iceberg books, plus folders of files, recipes, and trained models.", "Delta and Iceberg tables, views and metric views, volumes (files), functions, and registered models."] },
    { label: ["How you ask", "APIs"],
      polaris: ["The standard desk language every engine speaks.", "Iceberg REST API, plus Polaris’s own management API."],
      unity: ["The standard desk language, plus its own and Delta’s.", "Unity Catalog REST API, Iceberg REST API, and the UC Delta API for catalog-managed Delta tables."] },
    { label: ["How shelves are named", "Namespaces"],
      polaris: ["Rooms inside rooms, as deep as you like.", "catalog → nested namespaces → table."],
      unity: ["Always three levels: library, section, book.", "catalog.schema.table, exactly three levels."] },
    { label: ["Who may borrow", "Access control"],
      polaris: ["Roles: you get a badge, the badge comes with keys to certain rooms.", "RBAC: privileges go to catalog roles, catalog roles to principal roles, principal roles to principals."],
      unity: ["Owners and a list of who may read or change each thing. The paid version adds groups and finer rules.", "Owners and privileges such as SELECT and MODIFY; the OSS server has no groups. Databricks adds groups, row filters, column masks, and attribute-based policies."] },
    { label: ["Hosted for you by", "Managed service"],
      polaris: ["Snowflake, as Open Catalog.", "Snowflake Open Catalog (Snowflake now points new customers to its Horizon Catalog)."],
      unity: ["Databricks, built into every workspace.", "Unity Catalog in Databricks."] },
  ],
  config: {
    shared: ["spark.sql.catalog.lake = org.apache.iceberg.spark.SparkCatalog", "spark.sql.catalog.lake.type = rest"],
    polaris: [
      "spark.sql.catalog.lake.uri = http://localhost:8181/api/catalog",
      "spark.sql.catalog.lake.warehouse = lake",
      "spark.sql.catalog.lake.credential = <client-id>:<client-secret>",
      "spark.sql.catalog.lake.scope = PRINCIPAL_ROLE:ALL",
      "spark.sql.catalog.lake.header.X-Iceberg-Access-Delegation = vended-credentials",
    ],
    unity: [
      "spark.sql.catalog.lake.uri = http://localhost:8080/api/2.1/unity-catalog/iceberg",
      "spark.sql.catalog.lake.warehouse = lake",
      "spark.sql.catalog.lake.token = <uc-token>",
    ],
    note: "Same Iceberg client, same two first lines. Only the address and the sign-in change. On Databricks, Unity Catalog’s endpoint is /api/2.1/unity-catalog/iceberg-rest.",
  },
  fit: [
    ["Every table you run is Iceberg, and you want a vendor-neutral Apache project you can run yourself.", "Polaris"],
    ["You also run Delta tables, or want files, functions, and ML models governed in the same place.", "Unity Catalog"],
    ["You need both. An engine can configure two catalogs side by side and query them in one session.", "Both"],
  ],
  others: [
    ["Hive Metastore", "The original librarian from the Hadoop days. Many tools still speak to it."],
    ["AWS Glue Data Catalog", "Amazon’s managed catalog for data in AWS."],
    ["Snowflake Horizon Catalog", "Snowflake’s built-in catalog and governance layer."],
    ["Project Nessie", "Adds Git-style branches and commits across many tables."],
    ["Lakekeeper", "A lightweight Iceberg REST catalog written in Rust."],
  ],
  sources: [
    ["Apache Polaris documentation", "https://polaris.apache.org/releases/1.9.1/"],
    ["Apache Polaris graduates to a top-level project", "https://polaris.apache.org/blog/2026/02/19/apache-polaris-graduates-to-top-level-project"],
    ["What is Unity Catalog OSS?", "https://docs.unitycatalog.io/explanation/what-is-unity-catalog"],
    ["Use Iceberg REST clients with Unity Catalog", "https://docs.unitycatalog.io/how-to/iceberg-rest"],
    ["Iceberg REST catalog spec", "https://iceberg.apache.org/rest-catalog-spec/"],
  ],
};

/* ---------- The Reading room ---------- */
const URI = "http://catalog:8181/api/catalog";
export const engines = [
  { id: "spark", name: "Spark", img: "assets/spark.webp", sub: ["batch jobs", "Spark SQL"],
    ask: ["“Orders, please. I’ve a big batch job.”", `spark.sql.catalog.lake.type = rest\nspark.sql.catalog.lake.uri = ${URI}\nspark.sql.catalog.lake.warehouse = lake\n\nSELECT * FROM lake.sales.orders`] },
  { id: "trino", name: "Trino", img: "assets/trino.webp", sub: ["dashboards", "Trino"],
    ask: ["“Might I trouble you for sales.orders? A dashboard is waiting.”", `# etc/catalog/lake.properties\nconnector.name = iceberg\niceberg.catalog.type = rest\niceberg.rest-catalog.uri = ${URI}\niceberg.rest-catalog.warehouse = lake\niceberg.rest-catalog.vended-credentials-enabled = true\n\nSELECT * FROM lake.sales.orders`] },
  { id: "duckdb", name: "DuckDB", img: "assets/duckdb.webp", sub: ["a laptop", "DuckDB"],
    ask: ["“Orders! Quick, I’m on a laptop.”", `INSTALL iceberg; LOAD iceberg;\nATTACH 'lake' AS lake (\n  TYPE iceberg,\n  ENDPOINT '${URI}');\n\nSELECT * FROM lake.sales.orders;`] },
];
export const readingSteps = [
  {
    story: "Three patrons, three ways of talking. Spark wants a batch of orders, Trino wants them for a dashboard, DuckDB wants them on a laptop.",
    real: "Spark, Trino, and DuckDB are each configured with their own syntax, but all three point at the same Iceberg REST catalog.",
    guess: ["Guess: does each of them get its own copy of the orders book?", "Guess: does each engine get its own copy of the table?"],
    show: "ask",
    slip: `${c("# three configs, one address")}\n${URI}\n${c("# warehouse “lake” picks the catalog")}`,
  },
  {
    story: "Underneath the manners, the librarian hears the same question three times: where is orders, and may I read it?",
    real: "Each engine’s Iceberg REST client sends the same loadTable request, with the same access-delegation header.",
    show: "request",
    slip: `${k("GET")} /v1/lake/namespaces/sales/tables/orders\n${k("X-Iceberg-Access-Delegation")}: vended-credentials\n${c("# identical from Spark, Trino, and DuckDB")}`,
  },
  {
    story: `So they all get the same card: edition ${w.final.version}, the one with Flink’s new orders and Spark’s refund fixes from the front desk.`,
    real: `All three receive the same metadata location, ${META[w.final.version]}, the commit that landed after the two writers at the front desk.`,
    guess: ["Answer: no copies. One book, one card, three readers.", "Answer: no. One table, one metadata file, three readers."],
    show: "card",
    slip: `${c("// 200 OK, three times")}\n${k('"metadata-location"')}:\n  "${metadataLocation(w.final.version)}"`,
  },
  {
    story: `Each takes its own pass to the shelves and reads the same ${w.final.files.length} pages. DuckDB sees Flink’s new orders just like Trino does.`,
    real: `Each engine reads the same ${w.final.files.length} data files straight from S3 with its own vended credentials. Nothing is copied or exported.`,
    show: "files",
    slip: `${c("# the files edition " + w.final.version + " lists")}\n${w.final.files.map((f) => "s3://lake/sales/orders/data/" + f).join("\n")}`,
  },
];
export const readingFiles = w.final.files;

/* ---------- The Vault ---------- */
const sparkPass = requestPass("etl-spark", "sales.orders", 0);
const file = (table) => folder(table) + "data/00000-a1.parquet";
export const shelves = [
  ["sales.orders", "Orders"], ["sales.customers", "Customers"], ["hr.salaries", "Salaries"],
];
export const vaultSteps = [
  {
    story: "Spark shows its stamped pass at the orders shelf. The gate swings open.",
    real: "Spark reads the orders files with its vended credentials. They cover the table’s folder, so storage lets it in.",
    guess: ["Guess: will the same pass open the salaries shelf?", "Guess: do these credentials work outside the table’s folder?"],
    who: "spark", pass: "valid", gates: { "sales.orders": openFile(sparkPass, file("sales.orders"), 60) }, clock: "11:53",
    slip: `${k("GET")} ${file("sales.orders")}\n${c("// 200 OK: credentials scoped to")}\n${c("//   " + sparkPass.prefix + "*")}`,
  },
  {
    story: "Spark tries the same pass on the salaries shelf. The lock doesn’t budge: the pass names the orders shelf only.",
    real: "The same credentials can’t read the salaries folder. Their policy only covers the orders table’s prefix.",
    guess: ["Answer: no. A pass opens one shelf.", "Answer: no. Vended credentials are scoped to one table’s location."],
    who: "spark", pass: "valid", gates: { "sales.orders": "ok", "hr.salaries": openFile(sparkPass, file("hr.salaries"), 120) }, clock: "11:54",
    slip: `${k("GET")} ${file("hr.salaries")}\n${c("// 403 AccessDenied")}`,
  },
  {
    story: "DuckDB asks the librarian for the salaries book. DuckDB isn’t on its list, so no pass is stamped at all.",
    real: `bi-duckdb has no read grant on hr.salaries, so loadTable fails with ${requestPass("bi-duckdb", "hr.salaries").status} and no credentials are issued.`,
    who: "duckdb", pass: "none", refused: true, gates: { "hr.salaries": "no-pass" }, clock: "11:58",
    slip: `${k("GET")} /v1/lake/namespaces/hr/tables/salaries\n${c("// 403 Forbidden")}\n{ "error": { "type": ${k('"ForbiddenException"')}, "code": 403 } }`,
  },
  {
    story: `${PASS_SECONDS / 60} minutes later, Spark’s pass has run out. The orders gate shuts until Spark fetches a fresh stamp from the desk.`,
    real: `The credentials expire after ${PASS_SECONDS} seconds. Storage rejects them, and the engine asks the catalog again for fresh ones.`,
    who: "spark", pass: "expired", gates: { "sales.orders": openFile(sparkPass, file("sales.orders"), PASS_SECONDS) }, clock: "12:08",
    slip: `${k("GET")} ${file("sales.orders")}\n${c("// 400 ExpiredToken")}\n${c("# the engine loads the table again for new credentials")}`,
  },
  {
    story: "Then a sneak with an old ring of bucket keys walks straight past the desk and opens the salaries shelf. The librarian’s rules only stop people who ask the librarian.",
    real: "Long-lived bucket keys skip the catalog entirely: storage checks the keys, not the grants. Lock the bucket so only the catalog’s role can read it, and retire static keys.",
    who: "sneak", pass: "none", gates: { "hr.salaries": openFile("bucket-keys", file("hr.salaries")) }, clock: "12:10",
    slip: `aws s3 cp ${file("hr.salaries")} .   ${c("# old static keys")}\n${c("// 200 OK: no catalog involved")}\n${c("# fix: bucket policy allows only the catalog’s role;")}\n${c("#      revoke static access keys")}`,
  },
];
export const vaultNote = "Polaris adds one more rule: each table’s files must sit in their own folder that matches its namespace. Otherwise a pass scoped to one table’s folder could open another table’s files.";
export const vaultLabels = { spark: ["Spark", "etl-spark"], duckdb: ["DuckDB", "bi-duckdb"], sneak: ["A sneak", "static bucket keys"] };

/* ---------- The Annex ---------- */
const a = annex();
export const annexRun = a;
export const refNames = { main: ["Main", "main"], audit: ["Draft", "audit"], "eoy-2026": ["Year-end 2026", "eoy-2026"] };
export const snapNames = { 7741: ["Today’s pages", "snapshot 7741"], 8120: ["With refund fixes", "snapshot 8120"] };
export const annexSteps = [
  {
    story: "The orders book has one bookmark, Main, at today’s pages. Every reader follows Main.",
    real: "sales.orders has one ref, main, pointing at snapshot 7741. Readers use main unless they ask for another ref.",
    guess: ["Guess: if you make a draft copy to work on, are all the pages copied?", "Guess: does CREATE BRANCH copy data files?"],
    state: a.states[0], reader: 7741,
    slip: `SELECT * FROM lake.sales.orders   ${c("-- reads main")}`,
  },
  {
    story: "You ask for a draft. The librarian adds a second bookmark, Draft, at the same page. Nothing is copied.",
    real: "CREATE BRANCH adds a ref named audit at the same snapshot. No data files are written or copied.",
    guess: ["Answer: no. A draft is just a second bookmark.", "Answer: no. A branch is just another named pointer."],
    state: a.states[1], reader: 7741,
    slip: "ALTER TABLE lake.sales.orders CREATE BRANCH audit",
  },
  {
    story: "Spark writes the refund fixes into the draft. The Draft bookmark moves to the new pages; Main stays put, so readers see nothing yet.",
    real: `Writing to branch_audit commits snapshot ${a.write.snapshot} on audit only. main still points at 7741.`,
    state: a.states[2], reader: 7741,
    slip: `INSERT INTO lake.sales.orders.branch_audit\n  SELECT * FROM refund_fixes`,
  },
  {
    story: "Before anyone else sees it, you check the draft: the totals match finance. Trino’s dashboard still reads Main and shows yesterday’s numbers.",
    real: "Checks read the branch while production keeps reading main. This is the write-audit-publish pattern.",
    state: a.states[3], reader: 7741, checking: true,
    slip: `SELECT sum(amount) FROM lake.sales.orders.branch_audit  ${c("-- the draft")}\nSELECT sum(amount) FROM lake.sales.orders                ${c("-- still main")}`,
  },
  {
    story: "You publish. The librarian slides the Main bookmark forward to the draft’s pages, and every reader sees the fixes at once.",
    real: `fast_forward moves main to audit’s snapshot ${a.publish.snapshot} in one commit. It works because main hasn’t moved since audit branched off it.`,
    guess: ["Guess: what if someone changed the Main book while you worked on the draft?", "Guess: what if someone committed to main in the meantime?"],
    state: a.states[4], reader: a.publish.snapshot,
    slip: "CALL lake.system.fast_forward('sales.orders', 'main', 'audit')",
  },
  {
    story: "For the year-end audit, you pin a tag on this page. A tag never moves, and the pages it marks are never thrown away.",
    real: "CREATE TAG names snapshot 8120 for good. Snapshot expiry keeps every snapshot that a branch or tag still points at.",
    guess: [`Answer: the librarian would refuse to slide Main (RETRY). You’d redo your fixes on top of the new Main first.`, `Answer: fast_forward is refused (${a.refused.status}) because main is no longer an ancestor of audit. Re-apply the changes on the new main first.`],
    state: a.states[5], reader: a.publish.snapshot,
    slip: "ALTER TABLE lake.sales.orders CREATE TAG `eoy-2026`\nSELECT * FROM lake.sales.orders VERSION AS OF 'eoy-2026'",
  },
];
export const annexNote = "Iceberg branches belong to one table. Project Nessie branches a whole catalog, so you can change many tables on one branch and publish them together.";

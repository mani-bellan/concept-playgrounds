export function create({ id, customer, city, amount, status, version }) {
  const key = `WHERE id = '${id}'`;
  const target = amount + 20;
  return {
    name: "Transaction Town",
    title: "Can two cashiers edit one receipt?",
    intro: `${customer}’s ${city} receipt ${id} says ₹${amount} · ${status}. Try two corrections on a practice copy and see how one can disappear even when both cashiers see “saved”.`,
    chapters: [
      {
        title: "ACID: what does saved mean?",
        lesson: "A transaction groups database work between BEGIN and COMMIT. ROLLBACK discards the group. Atomicity means all or nothing. Consistency means preserving rules like a nonnegative balance; you must encode the rules. Isolation limits interference between transactions. Durability means a confirmed commit survives a crash under normal durable settings.",
        everyday: "Moving cash between two tills takes two entries. If you stop after subtracting from the first till, the shop appears to have lost money.",
        example: `File a review for ${id} and record who opened it. If the audit insert fails, roll back both writes. An email already sent outside the database won’t roll back, so don’t send it midway through.`,
        code: `BEGIN;
INSERT INTO reviews (receipt_id) VALUES ('${id}');
INSERT INTO audit (receipt_id, clerk) VALUES ('${id}', 'A');
COMMIT;  -- on success; otherwise issue ROLLBACK`,
        source: ["PostgreSQL · Transactions", "https://www.postgresql.org/docs/current/tutorial-transactions.html"],
        quiz: [
          { q: "The audit insert failed. What keeps a lone review out of the database?", options: ["Commit the review first", "Roll back the shared transaction", "Retry just the email"], answer: 1, why: "Atomicity covers the writes grouped together, not an earlier commit." },
          { q: "The server restarts just after confirming a commit. Which promise protects the entry?", options: ["Isolation", "Consistency", "Durability"], answer: 2, why: "Recovery uses persistent records of committed work." },
        ],
      },
      {
        title: "Locks: whose turn is it?",
        lesson: "In PostgreSQL, SELECT FOR UPDATE reserves the selected rows against competing changes until the transaction ends. Another writer may wait. Ordinary readers can still see committed data. Keep the lock short: a cashier waiting for a phone call could hold up a whole queue.",
        everyday: "Take the single editing pencil before copying a price. Other people can read the display, but the next editor must wait for the pencil before making a decision.",
        example: `Cashier A locks ${id} to check a ₹20 discount. If B requests the same lock under Read Committed, B waits and then sees A’s committed price. Locking after doing the arithmetic on an old copy is too late.`,
        code: `BEGIN;
SELECT amount FROM receipts ${key} FOR UPDATE;
-- Apply the discount only if affordable.
UPDATE receipts SET amount = amount - 20, version = version + 1
${key} AND amount >= 20;
COMMIT;`,
        source: ["PostgreSQL · Explicit locking", "https://www.postgresql.org/docs/current/explicit-locking.html"],
        quiz: [
          { q: "When should B reserve the row for a read–decide–write operation?", options: ["On the read used to decide", "After calculating the new price", "After commit"], answer: 0, why: "B needs a protected starting value, not just permission to write." },
          { q: "A still holds the row lock. What can an ordinary PostgreSQL SELECT see from another session?", options: ["A’s unfinished edit", "No rows in the table", "A committed version"], answer: 2, why: "A plain read can use an older visible version without asking for the editing lock." },
        ],
      },
      {
        title: "Isolation: which price can I see?",
        lesson: "A snapshot is a view of the database at one point in time. In PostgreSQL, Read Committed gives each plain SELECT a fresh snapshot. Repeatable Read keeps the snapshot from the transaction’s first data statement, plus your own edits. Serializable goes further: successful transactions must make sense in some one-at-a-time order. Be ready to retry an aborted transaction.",
        everyday: "Refreshing the menu twice can show two prices. Take a photo instead and both looks show the same menu, even if the shop changes its board.",
        example: `Read ₹${amount}, then let another session commit a ₹40 fee. Under Read Committed a second query can see ₹${amount + 40}. Run the report below to keep both reads on one snapshot.`,
        code: `BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT amount FROM receipts ${key};
-- A different session commits a fee here.
SELECT amount FROM receipts ${key};
COMMIT;`,
        source: ["PostgreSQL · Transaction isolation", "https://www.postgresql.org/docs/current/transaction-iso.html"],
        quiz: [
          { q: "Two plain reads see different prices after another cashier commits. What happened?", options: ["A dirty read of uncommitted data", "A nonrepeatable read", "A deadlock"], answer: 1, why: "The price changed between snapshots. Neither read needed unfinished data." },
          { q: "A Serializable transaction fails with a serialization error. What should the app retry?", options: ["The whole transaction from fresh reads", "Only COMMIT", "Only the final write with the old inputs"], answer: 0, why: "Earlier decisions may be invalid too. Bound retries and keep external effects safe to repeat." },
        ],
      },
      {
        title: "Concurrency: don’t erase a teammate",
        lesson: "Concurrent tasks overlap. Two workers can read the same price, calculate different replacements and take turns saving. The second replacement erases the first change: a lost update. For simple additions, let the database do the arithmetic. For decisions based on a prior read, check a version number that every writer increments.",
        everyday: "Two helpers count ten boxes. One adds four and posts 14. The other removes two and posts 8 from memory. The shelf has 12, not 8.",
        example: `A adds ₹40 and B subtracts ₹20. The correct total is ₹${target}. If A has already advanced version ${version}, B’s guarded replacement below matches zero rows. B must reread and reconsider the discount, not announce success.`,
        code: `UPDATE receipts
SET amount = ${amount - 20}, version = version + 1
${key} AND version = ${version};
-- Inspect the affected row count.`,
        source: ["PostgreSQL · UPDATE and affected rows", "https://www.postgresql.org/docs/current/sql-update.html"],
        quiz: [
          { q: "Which expression adds a fee to the current row rather than a cached price?", options: [`amount = ${amount + 40}`, "amount = 40", "amount = amount + 40"], answer: 2, why: "The database evaluates the addition against the row it updates." },
          { q: "A version check matched zero rows. What do we know?", options: ["The change was saved twice", "No matching row was changed", "The row is definitely locked"], answer: 1, why: "The version may have changed or the row may be gone. Check before retrying." },
        ],
      },
      {
        title: "OLTP or OLAP: till or trends?",
        lesson: "Online transaction processing (OLTP) handles short operations such as finding or changing one receipt. Online analytical processing (OLAP) scans many records to compare groups or periods. These are workloads, not strict product categories. Large scans compete with checkout for memory, disk and CPU even if they don’t block on row locks.",
        everyday: "The cashier answers “What did I pay?” while the owner studies a month of receipts to decide where to open next.",
        example: `Look up ${id} by its indexed key at checkout. For a regional report, group delivered receipts by city on a reporting copy. ${status === "Delivered" ? `This receipt contributes ₹${amount} to ${city}.` : `This ${status.toLowerCase()} receipt is excluded.`} Show the copy’s refresh time so yesterday’s numbers don’t look live.`,
        code: `-- OLTP
SELECT status FROM receipts ${key};
-- OLAP
SELECT city, SUM(amount) AS delivered_total
FROM receipts WHERE status = 'Delivered'
GROUP BY city;`,
        source: ["AWS · OLAP and OLTP", "https://aws.amazon.com/compare/the-difference-between-olap-and-oltp/"],
        quiz: [
          { q: "Which request is analytical?", options: ["Compare weekly totals across cities", "Look up one receipt", "Save a cashier’s correction"], answer: 0, why: "Grouping many records to compare trends is OLAP." },
          { q: "The reporting copy refreshes nightly. Where should support check a correction just committed?", options: ["Last night’s export", "The current transaction database", "A weekly average"], answer: 1, why: "The reporting copy can lag even when the write is durable." },
        ],
      },
    ],
    incidents: [
      {
        title: "The missing audit trail",
        story: `A review exists for ${id}, but nobody can see who opened it.`,
        evidence: ["Review insert → COMMIT", "Audit insert → unknown clerk → ROLLBACK"],
        q: "Why did the review survive?", options: ["The audit table is locked", "The first write was already committed", "The second insert was slow"], answer: 1,
        why: "Rollback only reaches the current transaction.", fix: "Insert the review and its audit entry inside one transaction. Force a bad clerk ID in a test and verify neither row remains.",
      },
      {
        title: "Two queues stop moving",
        story: "A correction and a payout each need the receipt and the shop wallet. Neither can finish.",
        evidence: ["Correction holds receipt, waits for wallet", "Payout holds wallet, waits for receipt", "Database aborts one transaction"],
        q: "What caused this deadlock?", options: ["A long report", "Too many receipts", "Each worker needs a lock held by the other"], answer: 2,
        why: "Waiting forms a cycle. Extra time alone won’t free either lock.", fix: "Take the receipt lock before the wallet lock in both paths. Retry the aborted transaction from the start with a retry limit.",
      },
      {
        title: "The vanished fee",
        story: `The receipt ends at ₹${amount - 20}, even though the fee and the discount both show success.`,
        evidence: [`Both read ₹${amount}`, `A saved ₹${amount + 40}, then B saved ₹${amount - 20}`, "Both commits confirmed"],
        q: "What explains the missing ₹40?", options: ["B replaced the price using a stale read", "A rolled back", "B applied the fee twice"], answer: 0,
        why: "B’s saved number includes only the discount. Waiting for A’s write lock didn’t refresh B’s calculation.", fix: "Use amount = amount + delta for each adjustment. Test with both cashiers reading before either writes.",
      },
      {
        title: "A dashboard that can’t add",
        story: "A report’s city subtotals disagree with its grand total. Both use exactly the same filters on the primary database.",
        evidence: ["Read Committed: city query starts at 12:00", "One new matching receipt commits at 12:01", "Grand total starts at 12:02 and includes the extra receipt"],
        q: "How can both figures be correct?", options: ["Both read uncommitted rows", "The queries saw different snapshots", "The new receipt was rolled back"], answer: 1,
        why: "Each query counted what was committed at its own start.", fix: "Sum the returned city subtotals, or run both queries in one PostgreSQL Repeatable Read transaction.",
      },
    ],
    labs: [
      {
        title: "Break the second write",
        task: "Use SQLite in memory. Insert a review and an invalid audit entry together. Roll back on the constraint error and count reviews. Then try a valid clerk.",
        hint: "A failed SQLite statement need not undo earlier statements. Explicitly roll back the transaction.",
        code: `import sqlite3
db = sqlite3.connect(":memory:")
db.execute("CREATE TABLE reviews (receipt TEXT)")
db.execute("CREATE TABLE audit (clerk TEXT NOT NULL)")
db.execute("BEGIN")
try:
    db.execute("INSERT INTO reviews VALUES (?)", ("${id}",))
    db.execute("INSERT INTO audit VALUES (?)", (None,))
    db.commit()
except sqlite3.IntegrityError:
    db.rollback()
print("Reviews:", db.execute("SELECT COUNT(*) FROM reviews").fetchone()[0])`,
        expected: "Reviews: 0",
        check: { q: "Replace None with 'A'. How many reviews now remain?", options: ["0", "1", "2"], answer: 1, why: "Both statements succeed and commit together." },
      },
      {
        title: "Catch a stale discount",
        task: "Model two cashiers with cached reads and separate autocommitted writes. Apply A’s fee, reject B’s stale discount, then recompute it. This tests the version check, not PostgreSQL lock timing.",
        hint: "Make both reads before either update. Use cursor.rowcount to distinguish a saved edit from a conflict.",
        code: `import sqlite3
db = sqlite3.connect(":memory:", isolation_level=None)
db.execute("CREATE TABLE ticket (amount INTEGER, version INTEGER)")
db.execute("INSERT INTO ticket VALUES (${amount}, ${version})")

def read():
    return db.execute("SELECT amount, version FROM ticket").fetchone()

def change(snapshot, delta):
    price, v = snapshot
    return db.execute("UPDATE ticket SET amount=?, version=version+1 WHERE version=?",
                      (price + delta, v)).rowcount

a, b = read(), read()
change(a, 40)
saved = change(b, -20)
print("B matched:", saved)
if not saved:
    change(read(), -20)
print("Final:", read())`,
        expected: `B matched: 0\nFinal: (${target}, ${version + 2})`,
        check: { q: "What if B skips the retry?", options: [`Only A’s fee remains: ₹${amount + 40}`, "Both changes vanish", "Both changes remain"], answer: 0, why: "A version guard rejects a stale edit. It doesn’t schedule another attempt." },
      },
      {
        title: "Read one, count many",
        task: "Load three receipts into SQLite. Look up one by ID, then sum only delivered amounts for the city. Change the first status and compare both answers.",
        hint: "Use a primary key for the lookup. Filter before grouping so refunds don’t contribute to the sum.",
        code: `import sqlite3
db = sqlite3.connect(":memory:")
db.execute("CREATE TABLE sales (id TEXT PRIMARY KEY, city TEXT, amount INTEGER, status TEXT)")
db.executemany("INSERT INTO sales VALUES (?, ?, ?, ?)", [
    ("${id}", "${city}", ${amount}, "${status}"),
    ("R2", "${city}", 100, "Delivered"),
    ("R3", "${city}", 300, "Refunded")
])
db.commit()
print(db.execute("SELECT status FROM sales WHERE id=?", ("${id}",)).fetchone()[0])
for city, total in db.execute("SELECT city, SUM(amount) FROM sales WHERE status='Delivered' GROUP BY city"):
    print(city, total)`,
        expected: `${status}\n${city} ${100 + (status === "Delivered" ? amount : 0)}`,
        check: { q: "Which receipt always drops out of the total when only the first status changes?", options: [id, "R2", "R3"], answer: 2, why: "R3 stays Refunded, so it never passes the Delivered filter." },
      },
    ],
    game: {
      title: "Night shift at the till",
      rules: "You’re the shift lead. Choose the next move at each stop, from opening a review to closing the books.",
      rounds: [
        { q: "Opening bell. A review and its log entry must appear together. Where does COMMIT go?", options: ["Before either insert", "Between inserts", "After both succeed"], answer: 2, why: "One commit covers both inserts in the same transaction." },
        { q: "A customer needs ten minutes to check a coupon. No write yet. What frees the till’s row lock?", options: ["End the transaction, then recheck after the call", "Leave the transaction open", "Refresh the screen"], answer: 0, why: "Ending the transaction releases the lock. Recheck because the row may change." },
        { q: "Two cashiers need a wallet and a receipt. How do you avoid a circular wait?", options: ["Both lock their favourite first", "Both lock receipt then wallet", "Double the timeout"], answer: 1, why: "A shared locking order prevents this two-resource cycle." },
        { q: `A saved ₹${amount + 40}. B still has ₹${amount} on screen. How should B apply a flat ₹20 discount?`, options: [`Set ₹${amount - 20}`, "Restore the original price", "Subtract ₹20 in the UPDATE"], answer: 2, why: `Subtracting from the current price keeps A’s fee: ₹${target}.` },
        { q: "A version guard rejects your edit. What’s next?", options: ["Read again and reconsider", "Remove the guard", "Print a success slip"], answer: 0, why: "A stale decision may no longer be valid." },
        { q: "Closing time. Compare twelve months of city sales without loading the busy tills. Where?", options: ["In the checkout transaction", "On an up-to-date reporting copy", "Inside a receipt lock"], answer: 1, why: "A reporting copy keeps the broad scan off the checkout database." },
      ],
    },
    simulator: {
      title: "Two cashiers, one receipt",
      goal: `On a practice copy of ${id} (₹${amount}), overlap A’s ₹40 fee and B’s ₹20 discount. Commit both and keep both changes: ₹${target}. Model: PostgreSQL Read Committed.`,
      controls: [
        ["Timing", "Overlap", "One at a time"],
        ["First writer", "A · fee", "B · discount"],
        ["Write method", "Replace from memory", "Add to current row", "Check version"],
        ["On version mismatch", "Stop", "Reread and retry"],
        ["First writer ends with", "Commit", "Rollback"],
      ],
      run([serial, reverse, method, retry, abort]) {
        const fee = { name: "A", delta: 40 };
        const discount = { name: "B", delta: -20 };
        const [first, second] = reverse ? [discount, fee] : [fee, discount];
        let price = amount;
        let v = version;
        let commits = 0;
        const rows = [], steps = [], sql = ["-- Interleaved log: use separate sessions A and B (Read Committed)"];
        function event(clerk, action, detail, statement) {
          rows.push([clerk.name, action, `₹${price} · v${v}`]);
          steps.push([`${clerk.name} · ${action}`, detail]);
          if (statement) sql.push(`-- ${clerk.name}\n${statement}`);
        }
        function read(clerk) {
          clerk.price = price;
          clerk.version = v;
          event(clerk, "Read", `A plain SELECT sees ₹${price} at version ${v}. It doesn’t reserve the row.`, `BEGIN;\nSELECT amount, version FROM receipts ${key};`);
        }
        function submit(clerk, waiting) {
          const delta = clerk.delta;
          const expression = method === 1 ? `amount ${delta > 0 ? "+" : "-"} ${Math.abs(delta)}` : clerk.price + delta;
          const guard = method === 2 ? ` AND version = ${clerk.version}` : "";
          const condition = guard ? ` only if the version is still ${clerk.version}` : "";
          event(clerk, waiting ? "Wait" : "Update", `Set amount to ${expression}${condition}. ${waiting ? "The other writer holds the row lock. This statement waits for it to end." : "This writer takes the row lock. The change is still private."}`, `UPDATE receipts SET amount = ${expression}, version = version + 1\n${key}${guard};`);
        }
        function commit(clerk) {
          const base = method === 1 ? price : clerk.price;
          const stale = base !== price;
          price = base + clerk.delta;
          v++;
          commits++;
          event(clerk, "Commit", `Starting from ₹${base}, the edit saves ₹${price} at version ${v}. ${stale ? "The cached price erased the earlier adjustment." : "The row lock is released."}`, "COMMIT;");
        }
        read(first);
        if (!serial) read(second);
        submit(first, false);
        if (!serial) submit(second, true);
        if (abort) event(first, "Rollback", `The tentative change is discarded. The row stays at ₹${price} and the lock is released.`, "ROLLBACK;");
        else commit(first);
        if (serial) {
          read(second);
          submit(second, false);
        }
        const conflict = method === 2 && second.version !== v;
        if (conflict) {
          event(second, "No match", `After waiting, version ${second.version} no longer matches ${v}. Zero rows changed. End this attempt.`, "-- UPDATE affected 0 rows\nROLLBACK;");
          if (retry) {
            read(second);
            submit(second, false);
          }
        }
        if (!conflict || retry) commit(second);
        const ok = !serial && commits === 2 && price === target;
        return {
          headers: ["Till", "Action", "Committed row"], rows, steps,
          stats: [["Final", `₹${price}`], ["Commits", `${commits}/2`], ["Lock waits", serial ? 0 : 1], ["Retries", conflict && retry ? 1 : 0]],
          ok: Boolean(ok),
          feedback: abort ? "The first writer rolled back. Let both cashiers commit."
            : serial ? "The total is right. Now overlap the transactions to test whether the method survives a stale read."
            : commits < 2 ? "The guard prevented an overwrite, but the second edit is missing. Retry from a fresh read."
            : !ok ? `${second.name} waited for the lock but still used ₹${second.price}. Try arithmetic on the current row or a version check with retry.`
            : conflict ? "The stale edit matched no rows. A fresh read let the second writer recalculate safely."
            : "After waiting, the second UPDATE applied its adjustment to the newly committed price. Both edits survived.",
          code: sql.join("\n"),
        };
      },
    },
  };
}

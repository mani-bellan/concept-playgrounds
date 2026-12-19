const debezium = ["Debezium PostgreSQL connector", "https://debezium.io/documentation/reference/stable/connectors/postgresql.html"];

function simulator({ id, status, amount }) {
  const snapshot = [
    [40, "r", "Quiet", "Paid"],
    [40, "r", id, "Placed"],
    [40, "r", "Test", "Open"],
  ];
  const log = [
    [41, "d", "Test", null],
    [42, "u", id, status],
    [43, "c", "New", "Placed"],
  ];
  return {
    title: "Rebuild the counter display",
    goal: `Show three live tickets: Quiet (never edited), ${id} (${status}, ₹${amount}) and New. Keep Test deleted even when the display receives the snapshot again at the end.`,
    controls: [
      ["Starting photo", "Skip", "Snapshot at 40"],
      ["Read changes", "After 41", "After 40"],
      ["Display retry", "None", "Resend photo last"],
      ["Write rule", "Last arrival wins", "Newest, forget deletes", "Newest, track deletes"],
    ],
    run([photo, aligned, retry, rule]) {
      const start = aligned ? 40 : 41;
      const changes = log.filter(([pos]) => pos > start);
      const events = [...(photo ? snapshot : []), ...changes, ...(photo && retry ? snapshot : [])];
      const view = new Map();
      const versions = new Map();
      const steps = [
        ["Take the photo", photo ? `At 40: Quiet is Paid, ${id} is Placed and Test is Open.` : "Starting empty. Quiet, Priya and Test already existed at 40."],
        ["Join the log", `Read ${changes.length} of ${log.length} changes. ${aligned ? "The first removes Test." : "Starting after 41 skips the deletion of Test."}`],
      ];
      let ignored = 0;
      const rows = events.map(([pos, op, key, value], index) => {
        const late = photo && index >= snapshot.length + changes.length;
        const previous = versions.get(key) ?? -1;
        const skip = rule !== 0 && pos <= previous;
        if (skip) {
          ignored++;
        } else {
          if (op === "d") view.delete(key);
          else view.set(key, value);
          if (op === "d" && rule === 1) versions.delete(key);
          else versions.set(key, pos);
        }
        const action = skip ? `Skip: ${pos} ≤ ${previous}` : op === "d" ? "Remove" : "Write";
        const frame = `${late ? "Retry " : ""}${pos} · ${op}`;
        const state = view.get(key) ?? "Absent";
        steps.push([`${frame} · ${key}`, `${action}. ${key} is now ${state}. ${view.size} live ticket(s).`]);
        return [frame, key, value ?? "Delete", action, state];
      });
      const correct = view.get("Quiet") === "Paid" && view.get(id) === status && view.get("New") === "Placed" && !view.has("Test");
      const ok = correct && Boolean(photo && retry);
      const feedback = !photo ? "Quiet never changes. What captures tickets that predate the log slice?"
        : !aligned ? "Test is still open. The photo stops at 40, but the stream skips the delete at 41."
        : !retry ? "The first pass matches. Now resend the snapshot after the live changes."
        : view.get(id) !== status ? `A retry replaced ${status} with Placed. Compare positions per ticket, not arrival times.`
        : view.has("Test") ? "Test came back. Removing its row also erased the evidence that 41 beat 40."
        : `All three match. Position 42 protects Priya and 41 protects the deletion. Ignored ${ignored} repeated reads.`;
      steps.push(["Check the display", feedback]);
      return {
        headers: ["Frame · op", "Ticket", "Incoming", "Decision", "Ticket after"], rows,
        stats: [["Live tickets", view.size], [id, view.get(id) ?? "Absent"], ["Test", view.get("Test") ?? "Absent"], ["Ignored", ignored]],
        steps, ok, feedback,
        code: `# One change per position; all photo rows share cut 40.
photo = ${photo ? JSON.stringify(snapshot) : "[]"}
log = ${JSON.stringify(log).replace("null", "None")}
frames = photo + [row for row in log if row[0] > ${start}]${retry ? " + photo" : ""}
display, seen = {}, {}
for pos, op, key, value in frames:
${rule ? "    if pos <= seen.get(key, -1):\n        continue\n    seen[key] = pos\n" : ""}    if op == 'd':
        display.pop(key, None)${rule === 1 ? "\n        seen.pop(key, None)" : ""}
    else:
        display[key] = value
print(display)`,
      };
    },
  };
}

export function create(order) {
  const { id, status, city, amount, customer } = order;
  return {
    name: "Change Camera",
    title: "What changed between two photos?",
    intro: `${customer}’s ₹${amount} order in ${city} went from Placed to ${status}. Follow the receipt from the database to a second screen, even through a restart.`,
    simulator: simulator(order),
    chapters: [
      {
        title: "CDC: catch the edits",
        lesson: "Change data capture (CDC) records changes to stored data. A query for current rows answers ‘what’s here?’ A log-based change feed can also tell you what was inserted, edited or deleted between queries. A downstream app can keep the history or use it to maintain a current copy.",
        everyday: "Two photos of an empty counter look identical. A video shows the ticket that arrived and was taken away in between.",
        example: `The cashier updates ${id} instead of adding a second order. The kitchen needs one ticket. Support wants a timeline with both versions.`,
        code: `INSERT INTO orders (id, status) VALUES ('${id}', 'Placed');
UPDATE orders SET status = '${status}' WHERE id = '${id}';
-- Two committed changes, one current row`,
        source: ["Debezium overview", "https://debezium.io/documentation/reference/stable/architecture.html"],
        quiz: [
          { q: "What can two scans of current rows miss?", options: ["A row present in both scans", "A ticket created and removed between scans", "The final status in the second scan"], answer: 1, why: "Neither scan sees the short-lived ticket. A complete change feed includes both operations." },
          { q: "One order has three status edits. How many rows should a current orders screen show for it?", options: ["Three", "Four", "One"], answer: 2, why: "The edits belong to the same ID. Keep separate versions for history, not for the live ticket count." },
        ],
      },
      {
        title: "Debezium: read the label",
        lesson: "A Debezium connector translates database changes into events. In a Kafka Connect setup it sends them to Kafka topics. For a table keyed by order ID, the key tells you which order. The event body labels a create (c), update (u), delete (d) or snapshot read (r).",
        everyday: "A runner carries a slip with a table number on the outside. Inside are instructions and the revised order.",
        example: `A shortened update for ${id} is below. The new row lives in after. On a delete, after is null. How much of the old row appears in before depends on PostgreSQL’s replica identity settings; often only the key is available.`,
        code: `key: {"id":"${id}"}
value: {"op":"u", "before":{"id":"${id}"},
        "after":{"id":"${id}","status":"${status}"}}`,
        source: debezium,
        quiz: [
          { q: "Where does a current copy get the new status on an update?", options: ["after", "before", "op"], answer: 0, why: "after contains the updated row. op tells you what happened, not the new status." },
          { q: "An event has op d and after is null. What identifies the ticket to remove?", options: ["The next event", "The order ID in the key", "The old price"], answer: 1, why: "A keyed delete can identify a row without carrying all its old fields." },
        ],
      },
      {
        title: "WAL: find your place",
        lesson: "PostgreSQL writes recovery information to a write-ahead log (WAL) before changed data pages reach disk. Logical decoding turns log records into changes for a connector. An LSN is a position in that log. A logical replication slot tracks the reader’s progress and can hold back removal of needed WAL.",
        everyday: "The cashier keeps till rolls until the accountant checks them off. If the accountant stops coming, the cupboard fills up.",
        example: "Our camera numbers changes 41, 42, 43 for practice. Real LSNs are byte positions, not consecutive event IDs. Multiple events can share a position; use the connector’s full resume information. A Kafka offset belongs to a topic partition, not the WAL.",
        code: `SELECT slot_name, active, restart_lsn, confirmed_flush_lsn
FROM pg_replication_slots
WHERE slot_type = 'logical';`,
        source: ["PostgreSQL logical decoding concepts", "https://www.postgresql.org/docs/current/logicaldecoding-explanation.html"],
        quiz: [
          { q: "The connector stops while orders keep arriving. What might grow on the database server?", options: ["The number of primary keys per row", "The connector’s reading speed", "WAL retained for the slot"], answer: 2, why: "The slot may still need older records. Monitor retained bytes and free disk, even while the reader is offline." },
          { q: "Which bookmark refers to a position in PostgreSQL WAL?", options: ["An LSN", "A Kafka partition offset", "A receipt ID"], answer: 0, why: "The source log and the message broker have separate numbering systems." },
        ],
      },
      {
        title: "Snapshots: join the live feed",
        lesson: "A consistent initial snapshot reads existing rows as of one boundary. Start the stream from the matching point so changes during the scan are covered. A read event means ‘already here’, not ‘just ordered’. The snapshot cannot tell you every status before that boundary.",
        everyday: "Freeze the seating chart at noon. While you copy it, a colleague writes down every move since noon, not just the moves after you finish copying.",
        example: `The photo shows ${id} as Placed. While the scan runs, Test disappears at 41 and Priya’s ticket changes at 42. Starting after 42 leaves both tickets wrong. Quiet never changes, so it needs the photo.`,
        code: `40  r  Quiet      Paid
40  r  ${id}    Placed
40  r  Test       Open
----- snapshot boundary -----
41  d  Test       —
42  u  ${id}    ${status}`,
        source: debezium,
        quiz: [
          { q: "Which ticket is missing from an empty copy fed only changes after noon?", options: ["A ticket created at 12:05", "An untouched ticket from 11:30", "A ticket created at 12:10"], answer: 1, why: "Quiet rows produce no new events. A starting snapshot brings them across." },
          { q: "A photo includes everything through 40. Which changes must follow in this model?", options: ["Only those after the scan finishes", "Only new inserts", "All changes after 40"], answer: 2, why: "The snapshot boundary, not the finish time, decides where coverage must continue." },
        ],
      },
      {
        title: "Incremental loads: survive a retry",
        lesson: "An incremental load applies the next changes instead of copying everything again. Save progress only through durable writes. A crash before that checkpoint can cause replay. An idempotent write gives the same result when repeated. Replacing by ID handles an immediate duplicate, but a late old version can still overwrite a newer one.",
        everyday: "A revised menu arrives before yesterday’s envelope. Keep the revision number even for a dish crossed off the menu, or an old sheet could put it back.",
        example: "Here every change has a unique increasing sequence number. Track the highest applied number per key, even for deletes, for as long as older events can return. Persist the number and the change together. A checkpoint for the whole stream is separate: it must not skip unfinished work.",
        code: `if seq > seen.get(key, -1):
    if op == 'd':
        rows.pop(key, None)
    else:
        rows[key] = after
    seen[key] = seq`,
        source: ["PostgreSQL INSERT and ON CONFLICT", "https://www.postgresql.org/docs/current/sql-insert.html"],
        quiz: [
          { q: "Writes 41 and 43 are durable. Write 42 is still pending. Through which number is the batch safe to checkpoint?", options: ["41", "42", "43"], answer: 0, why: "A restart after 43 would miss 42. Advance only through an unbroken run of completed work." },
          { q: "Test was deleted at 41. Why remember 41 after removing the row?", options: ["To count it as a sale", "To reject an old read at 40", "To stop new orders at 43"], answer: 1, why: "Without a deletion marker, an old retry can look like a brand-new ticket." },
        ],
      },
    ],
    incidents: [
      {
        title: "The midnight rush that never happened",
        story: "Every phone buzzed with a new-order alert when the first connector started.",
        evidence: ["900 alerts, 0 new checkouts", "All 900 events had op r", "The alert handler fires whenever after is present"],
        q: "What did the handler count?", options: ["Old tickets read during setup", "Rolled-back purchases", "Deletes"], answer: 0,
        why: "Snapshot rows also have an after image. Its presence alone says nothing about when a purchase happened.",
        fix: "Use reads to seed the display. For new-order alerts, accept creates and deduplicate by order ID before notifying.",
      },
      {
        title: "The disappearing disk space",
        story: "The warehouse is offline for maintenance. Now the orders database is low on disk too.",
        evidence: ["Orders table size nearly flat", "Logical slot inactive for six hours", "Retained WAL grew from 1 GB to 28 GB"],
        q: "What explains both the timing and the growth?", options: ["Repeated snapshot alerts", "A missing status column", "A stalled reader holding WAL"], answer: 2,
        why: "Even updates that leave the table roughly the same size can generate a lot of WAL. The slot is not advancing.",
        fix: "Protect free space, restore the reader and verify that slot progress resumes. Alert on retained bytes. Dropping a needed slot can lose continuity and require a fresh snapshot.",
      },
      {
        title: "The ticket that never left",
        story: "The test ticket was removed during setup but still appears on the new display.",
        evidence: ["Snapshot through 40 includes Test", "Database audit: delete Test at 41", "First streamed change: 42; no retries"],
        q: "Where was the ticket lost from the change feed?", options: ["The display sorted it incorrectly", "The handoff skipped 41", "A retry put it back"], answer: 1,
        why: "The photo predates the delete, and the stream begins too late to deliver it.",
        fix: "Rebuild from a consistent snapshot with its matching connector position, or replay the missing range if retained. Reconcile keys as well as counts.",
      },
      {
        title: "Two pizzas on the report",
        story: `The daily report adds ₹${amount * 2} in placed orders for one ₹${amount} checkout.`,
        evidence: [`Two creates for ${id} with the same source event identity`, "First write succeeded, then the loader crashed before saving progress", "Each delivery increments the total"],
        q: "What made one purchase count twice?", options: ["A replay repeated an addition", "A missing snapshot", "A delete with no after image"], answer: 0,
        why: "The restart correctly repeated uncheckpointed work. Adding the price again changed the result.",
        fix: "Store one purchase per order ID and sum those rows, or record processed event identities in the same transaction as the increment. Checkpoint after commit.",
      },
    ],
    labs: [
      {
        title: "Split reads from sales",
        task: "Count new orders and total their original prices. Include creates only. Try removing the filter and predict which prices repeat.",
        hint: "A read and an update both carry a price, but neither starts an order.",
        code: `events = [('r', 'Quiet', 100), ('c', '${id}', ${amount}),
          ('u', '${id}', ${amount}), ('c', 'New', 150)]
prices = [price for op, key, price in events if op == 'c']
print(len(prices), sum(prices))`,
        expected: `2 ${amount + 150}`,
        check: { q: "Why leave the update out?", options: ["Updates have no price", "It edits an existing purchase", "It removes the ticket"], answer: 1, why: "The metric is gross value at creation. A later status edit is not another purchase." },
      },
      {
        title: "Move the handoff by one",
        task: "Build the display from a photo and two changes. Compare starting after 40 with starting after 41. Print the start, Priya’s status and whether Test survives.",
        hint: "Copy the original dictionary for each run. Never reuse the previous run’s display.",
        code: `photo = {'${id}': 'Placed', 'Test': 'Open'}
log = [(41, 'Test', None), (42, '${id}', '${status}')]
for start in (40, 41):
    rows = photo.copy()
    for pos, key, value in log:
        if pos <= start:
            continue
        if value is None:
            rows.pop(key, None)
        else:
            rows[key] = value
    print(start, rows['${id}'], 'Test' in rows)`,
        expected: `40 ${status} False\n41 ${status} True`,
        check: { q: "Why is checking Priya’s status alone misleading?", options: ["Both runs miss her edit", "Test changes her status", "Both get 42 but only one gets 41"], answer: 2, why: "A correct sample row can hide a missing delete for a different ID." },
      },
      {
        title: "Stop the ghost ticket",
        task: "Reject an immediate duplicate and two stale reads. Print the live display, number of skips and last known Test position. Then try forgetting the position on delete.",
        hint: "Use separate dictionaries for visible rows and the newest position seen for each key.",
        code: `frames = [(40, 'Test', 'Open'), (41, 'Test', None),
          (42, '${id}', '${status}'), (42, '${id}', '${status}'),
          (40, '${id}', 'Placed'), (40, 'Test', 'Open')]
rows, seen = {}, {}
skips = 0
for pos, key, value in frames:
    if pos <= seen.get(key, -1):
        skips += 1
        continue
    seen[key] = pos
    if value is None:
        rows.pop(key, None)
    else:
        rows[key] = value
print(rows, skips, seen.get('Test'))`,
        expected: `{'${id}': '${status}'} 3 41`,
        check: { q: "If the delete also removes seen['Test'], what happens at the end?", options: ["Test returns as Open", "The duplicate at 42 is accepted", "Nothing changes"], answer: 0, why: "The final read at 40 beats the default of −1 when 41 has been forgotten." },
      },
    ],
    game: {
      title: "Night shift in the darkroom",
      rules: "Develop one frame at a time. The display starts empty. Choose the right move for each frame, assuming the previous ones were handled correctly. Keep the newest position per ticket, even after deletion.",
      rounds: [
        { q: "Photo 40 · r · Test Open. What goes on the display?", options: ["Nothing until a create arrives", "Test Open, without a new-sale alert", "Two Test tickets"], answer: 1, why: "A photo supplies the starting row. It is not a new purchase." },
        { q: `Photo 40 · r · ${id} Placed. We already saw 40 on Test.`, options: ["Skip every 40", "Replace Test", "Add Priya alongside Test"], answer: 2, why: "A photo can contain many keys at one boundary. Track them separately." },
        { q: "Frame 41 · d · Test. What survives?", options: ["The marker Test → 41, no live Test", "Test Open at 40", "No trace of Test anywhere"], answer: 0, why: "Keep the position to reject a stale retry." },
        { q: `Frame 42 · u · ${id} ${status}. How many tickets are visible now?`, options: ["Zero", "One", "Two"], answer: 1, why: "Priya’s ticket changes in place. Test is still gone." },
        { q: "Late photo 40 · r · Test Open. The display has no Test row.", options: ["Add it as new", "Replace Priya", "Skip the stale read"], answer: 2, why: "The deletion marker at 41 is newer than the photo." },
        { q: "Restart! The display is durable through 42 but progress was saved through 41. Frame 42 returns. What now?", options: ["Skip the duplicate and record progress through 42", "Add a second ticket", "Clear the display"], answer: 0, why: "The stored position for Priya already covers 42. Repeating the load safely closes the checkpoint gap." },
      ],
    },
  };
}

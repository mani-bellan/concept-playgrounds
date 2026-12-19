const docs = (label, page) => [
  `Apache Airflow · ${label}`,
  `https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/${page}.html`,
];

function tower(order, net) {
  const clock = minute => `09:${String(minute).padStart(2, '0')}`;
  const plans = [
    'load >> [check, total]\ntotal >> publish',
    'load >> check >> total >> publish',
    'load >> [check, total]\n[check, total] >> publish',
  ];
  return {
    title: 'The 09:13 dispatch',
    goal: `Publish one verified summary for 08:00–09:00 UTC by 09:13, including ${order.customer}’s ${order.id}. Import starts at 09:00 but the file opens at 09:05. Check and Total have separate workers. The first publish writes successfully but loses its reply, so it retries once.`,
    controls: [
      ['Import retries', 'None', 'One', 'Two'],
      ['Wait after failure', '2 min', '4 min'],
      ['Task dependencies', 'Publish after Total alone', 'Check then Total then Publish', 'Check and Total in parallel, wait for both'],
      ['Summary write', 'Append a row', 'Upsert by city and hour'],
    ],
    run([retries, wait, plan, upsert]) {
      const delay = wait ? 4 : 2;
      const rows = [];
      const steps = [];
      const ends = [];
      function task(name, start, duration, state, why) {
        const end = start + duration;
        rows.push([name, clock(start), clock(end), state]);
        steps.push([`${clock(start)} · ${name}`, why]);
        ends.push(end);
        return end;
      }

      let start = 0;
      let loaded;
      let finish;
      let copies = 0;
      let feedback;
      for (let attempt = 0; attempt <= retries; attempt++) {
        const name = `Import ${attempt + 1}`;
        if (start >= 5) {
          loaded = task(name, start, 2, 'Loaded', `The file is open. Read ${order.count} order(s) including ${order.id} (${order.status}, ₹${order.amount}).`);
          break;
        }
        const retry = attempt < retries;
        const failed = task(name, start, 1, retry ? 'Retry' : 'Failed',
          `No file at ${clock(start)}. The probe takes one minute. ${retry ? `Wait ${delay} minutes after it fails.` : 'No retries left.'}`);
        start = failed + delay;
      }

      if (!loaded) {
        for (const name of ['Check', 'Total', 'Publish']) rows.push([name, '—', '—', 'Blocked']);
        steps.push(['Hold dispatch', 'No successful import means no input for either branch. Nothing was written.']);
        feedback = 'The last import started before 09:05. Count a minute for each failed probe, then add the retry delay.';
      } else {
        const checked = task('Check', loaded, 3, 'Passed', 'Verify IDs and reconcile the file count. This takes three minutes.');
        const total = task('Total', plan === 1 ? checked : loaded, 2, `₹${net}`, `Sum delivered orders in ${order.city}. ${plan === 1 ? 'Total waited for Check.' : 'Total runs alongside Check.'}`);
        const publish = plan === 2 ? Math.max(total, checked) : total;
        const committed = task('Publish 1', publish, 1, 'Reply lost', `${publish < checked ? 'Check is still running!' : 'Both inputs are ready.'} The store commits one row but the worker times out. Retry after one minute.`);
        copies = upsert ? 1 : 2;
        finish = task('Publish 2', committed + 1, 1, `${copies} row${upsert ? '' : 's'}`, upsert
          ? `The same (${order.city}, 08:00) key replaces the first summary. Readers see ₹${net}.`
          : `Append stores both summaries. Readers see ${2 * order.count} orders and ₹${2 * net}.`);
        if (publish < checked) feedback = 'Publish began before Check passed. A successful retry cannot undo an early release.';
        else if (!upsert) feedback = 'Two rows survived the timeout. Use a stable summary key so repeating the write has the same effect.';
        else if (finish > 13) feedback = `Safe, but ${finish - 13} min late. Run independent work together and aim for a probe right at 09:05.`;
      }
      const elapsed = Math.max(...ends);
      return {
        headers: ['Task', 'Start', 'End', 'Result'], rows,
        bars: rows.map((_, i) => (ends[i] ?? 0) / elapsed),
        stats: [['Confirmed', finish ? clock(finish) : 'Never'], ['Rows stored', copies], ['Reported net', copies ? `₹${copies * net}` : '—']],
        steps, ok: !feedback,
        feedback: feedback ?? `Cleared at ${clock(finish)}. Check and Total overlapped, both finished before publication, and the retry left just one summary.`,
        code: `# Airflow TaskFlow fragment inside the hourly DAG
# Each task uses the run’s interval and shared storage.
load = import_orders.override(
    retries=${retries}, retry_delay=timedelta(minutes=${delay})
)()
check = verify_orders()
total = sum_delivered()
publish = write_summary.override(
    retries=1, retry_delay=timedelta(minutes=1)
)(mode="${upsert ? 'upsert_city_hour' : 'append'}")
${plans[plan]}`,
      };
    },
  };
}

export function create(order) {
  const { id, customer, city, amount, status, count } = order;
  const receiptNet = status === 'Delivered' ? amount : 0;
  const net = receiptNet * count;
  return {
    name: 'Pipeline Control Tower',
    title: 'Is it safe to publish yet?',
    intro: `QuickBite needs an hourly sales report. Guide ${customer}’s receipt ${id} through a late import and two parallel tasks, then recover a lost reply without counting the sale twice.`,
    chapters: [
      {
        title: 'Airflow DAGs: draw the flight plan',
        lesson: 'Apache Airflow coordinates work. A directed acyclic graph (DAG) names the tasks and draws arrows between them. Directed means each arrow points one way. Acyclic means you can’t follow arrows back to your starting point. A DAG is the plan; each DAG run is one use of that plan. A task instance is one task in a particular run. It can be queued, running, successful or failed.',
        everyday: 'A printed boarding checklist stays the same all week. Each flight gets a fresh copy with its own ticks. Finishing yesterday’s inspection does not clear today’s aircraft.',
        example: `QuickBite reuses one plan each hour. The 08:00 run imports ${id} from ${city}; the 09:00 run can still be waiting. In this Airflow 3 example, defining the DAG records the work. Workers run the task bodies later.`,
        code: `from airflow.sdk import DAG, task
import pendulum

@task
def read_receipt():
    return "${id}"

@task
def report(receipt):
    print(receipt)

with DAG("receipt_demo", schedule=None,
         start_date=pendulum.datetime(2026, 1, 1, tz="UTC")):
    report(read_receipt())  # one manual run per trigger`,
        source: docs('DAGs', 'dags'),
        quiz: [
          { q: 'One plan runs hourly for three hours. How many DAG runs?', options: ['One', 'Three', 'One per task'], answer: 1, why: 'Each scheduled interval gets a distinct run of the same plan.' },
          { q: 'Which plan contains a cycle?', options: ['Read → Check → Read', 'Read → Check → Send', 'Read feeds both Check and Total'], answer: 0, why: 'Read would wait for Check, which already waits for Read. Repeat the work with a new run, not a backward arrow.' },
        ],
      },
      {
        title: 'Dependencies: wait for both clearances',
        lesson: 'An upstream task is a prerequisite. With the default all_success trigger rule, every direct upstream task must succeed before a task can run. Independent tasks can overlap if workers are free. An arrow orders work; it does not itself copy a file between workers.',
        everyday: 'Catering and luggage crews can board supplies at the same time. Departure waits for the slower crew. If the baggage belt breaks, finishing the meals sooner won’t help.',
        example: `After import, Check verifies IDs in three minutes. Total takes two minutes to count only delivered sales. For this batch, ${count} × ₹${amount} with status ${status} contributes ₹${net}. Both tasks read the same stored file. Publish waits three minutes, not five.`,
        code: `# Airflow tasks already created in the DAG
load >> [check, total]       # fan out
[check, total] >> publish    # join`,
        source: docs('Tasks', 'tasks'),
        quiz: [
          { q: 'Check fails permanently. Total succeeds. What happens to Publish under all_success?', options: ['It sends a warning row', 'It runs with just Total', 'It cannot run'], answer: 2, why: 'Check is a required parent. Airflow can mark Publish upstream_failed without starting it.' },
          { q: 'Both branches start at 09:07. Check takes three minutes and Total takes two. Earliest safe start for Publish?', options: ['09:09', '09:10', '09:12'], answer: 1, why: 'The later finish is 09:10. Independent work can overlap.' },
        ],
      },
      {
        title: 'Scheduling: which hour belongs to this run?',
        lesson: 'A data interval is the slice of time a run processes. With an hourly data-interval timetable, Airflow schedules a run after its interval ends. Its logical date marks the start, not the time the worker starts. Use the supplied bounds even if a worker starts late.',
        everyday: 'The 08:00–09:00 boarding log closes at 09:00. Collecting it at 09:07 does not move seven minutes of the next flight into this log.',
        example: `Suppose ${id} arrived at 08:59 UTC. Include the start and exclude the end: 08:59 belongs here, but exactly 09:00 belongs to the next hour. This explicit timetable avoids relying on cron defaults. It doesn’t promise the source file is ready.`,
        code: `from airflow.timetables.interval import CronDataIntervalTimetable

# Pass this as schedule=hourly on the DAG
hourly = CronDataIntervalTimetable("0 * * * *", timezone="UTC")

# Inside a task with Airflow context
start = context["data_interval_start"]
end = context["data_interval_end"]
batch = [r for r in rows if start <= r.time < end]`,
        source: docs('DAG runs and data intervals', 'dag-run'),
        quiz: [
          { q: 'A worker starts at 09:12 for the interval beginning 08:00. Which window should it read?', options: ['08:00 up to 09:00', '08:12 up to 09:12', '09:00 up to 10:00'], answer: 0, why: 'Queueing affects execution time, not the assigned interval.' },
          { q: 'Which interval owns an event stamped exactly 09:00?', options: ['Both adjacent hours', 'The hour ending at 09:00', 'The hour starting at 09:00'], answer: 2, why: 'An inclusive lower bound and exclusive upper bound assign each timestamp once.' },
        ],
      },
      {
        title: 'Retries: what if the write worked?',
        lesson: 'A retry repeats a failed task instance, not the whole DAG. Two retries allow three attempts. A delay gives a temporary fault time to clear. Before retrying a write, make it idempotent: running it twice with the same input must leave the same result as running it once.',
        everyday: 'The radio cuts out after you send a departure time. Repeating “set gate 4 to 09:13” is safe. Repeating “add five minutes” could delay the flight twice.',
        example: `The database saves ₹${net} for ${city} but the reply never reaches Airflow. Appending again creates two rows, even when revenue is zero. An upsert inserts the summary if absent or replaces the value at the same unique city and hour key.`,
        code: `# Inside a TaskFlow DAG; import timedelta from datetime
send = write_summary.override(
    retries=2, retry_delay=timedelta(minutes=4)
)(mode="upsert_city_hour")

# Model of the write, not a running increment:
summaries[(city, interval_start)] = net`,
        source: docs('Task lifecycle', 'tasks'),
        quiz: [
          { q: 'A task fails at 09:01 with a four-minute retry delay. Earliest retry?', options: ['09:04', '09:05', '09:01'], answer: 1, why: 'Count from failure, not from the start of the first attempt. A busy worker may add more delay.' },
          { q: 'Which write is safe to repeat for a fixed hourly snapshot?', options: ['Add the total again', 'Append with a fresh random ID', 'Replace the total for its unique city and hour'], answer: 2, why: 'A stable key and replacement value make the second write converge on the first result.' },
        ],
      },
      {
        title: 'Backfills: repair the missing hours',
        lesson: 'A backfill creates runs for selected historical intervals. Catchup is different: when enabled, the scheduler creates missing scheduled runs automatically. For a repair, inspect the gaps, choose how to handle existing runs and limit concurrency so the live report still has workers.',
        everyday: 'Two pages vanished from Monday’s flight log. Reprint those pages from Monday’s archive. Copying today’s departures into the empty slots would fill the binder but ruin the record.',
        example: `The 07:00 and 08:00 runs on July 3 are missing; 09:00 is healthy. Preview the two logical dates first. Read each archived hour, including ${id} in the second one. With reprocessing set to none, an existing failed run would need a different policy.`,
        code: `# Airflow 3 CLI: preview only; remove --dry-run after review
airflow backfill create --dag-id hourly_sales \\
  --from-date 2026-07-03T07:00:00+00:00 \\
  --to-date 2026-07-03T08:00:00+00:00 \\
  --reprocess-behavior none --max-active-runs 1 \\
  --dry-run`,
        source: docs('Backfill', 'backfill'),
        quiz: [
          { q: 'Only July 3 at 08:00 is missing. What input belongs in its repair?', options: ['The latest hour', 'The whole month', 'The archived 08:00–09:00 interval on July 3'], answer: 2, why: 'The repair must reconstruct that specific historical slice.' },
          { q: 'Why cap active backfill runs?', options: ['To limit competition with live work', 'To change the logical dates', 'To prevent every duplicate write'], answer: 0, why: 'A cap controls simultaneous work. Safe writes still need stable keys.' },
        ],
      },
    ],
    incidents: [
      {
        title: 'The green report with unchecked receipts',
        story: 'Dispatch sent a sales report. One minute later the ID check rejected the file.',
        evidence: ['09:09 Total succeeded; Publish started', '09:10 Check failed: duplicate receipt', 'Only Total points to Publish'],
        q: 'What allowed the premature release?', options: ['Too few retries', 'A missing Check → Publish edge', 'A slow dashboard'], answer: 1,
        why: 'The scheduler saw every declared prerequisite succeed. It cannot infer the missing one.',
        fix: 'Require both Check and Total under all_success. Withdraw the bad report, correct the input and rerun the affected tasks.',
      },
      {
        title: 'Seven minutes disappear',
        story: 'The 08:00 report lost its first seven minutes. The previous run started on time.',
        evidence: ['Assigned interval: 08:00–09:00 UTC', 'Worker started at 09:07', 'Query: event_time >= now() - 1 hour AND event_time < now()'],
        q: 'What shifted the window?', options: ['The query used the worker’s clock', 'The file contained no IDs', 'The task had two parents'], answer: 0,
        why: 'At 09:07 the query starts at 08:07 and borrows seven minutes from the next hour.',
        fix: 'Bind the query to the interval bounds. Rebuild affected summaries and check adjacent boundaries for overlaps.',
      },
      {
        title: 'One flight, two manifests',
        story: `${city} has two summaries for one hour, both listing ${id}. Airflow shows one successful run.`,
        evidence: ['Attempt 1: database COMMIT, client timeout', 'Attempt 2: INSERT succeeded', 'Two row IDs, same city and hour'],
        q: 'What caused the duplicate?', options: ['Two scheduled intervals', 'A missing worker', 'A retry appended after a committed write'], answer: 2,
        why: 'The first task attempt failed from the client’s perspective. Its write survived.',
        fix: 'Reconcile duplicate rows against the source. Enforce uniqueness on city and interval start, then upsert the complete total.',
      },
      {
        title: 'Yesterday crowds out today',
        story: 'A month of hourly repairs began at noon. Live tasks are ready but still queued.',
        evidence: ['All eight shared worker slots are running historical imports', 'No failed tasks', 'Live input is available'],
        q: 'How can dispatch protect live work?', options: ['Shorten retry delays', 'Limit repair concurrency and reserve live capacity', 'Remove dependencies'], answer: 1,
        why: 'The queue needs capacity, not another attempt. Removing checks would only make the result less safe.',
        fix: 'Throttle backfill runs, isolate repair work in a bounded worker pool and monitor live queue time before raising the limit.',
      },
    ],
    labs: [
      {
        title: 'Find the earliest departure',
        task: 'Compute the earliest finish minute of each task with unlimited workers. Then change Check from 3 to 1. Does Publish move two minutes earlier?',
        hint: 'Tasks are listed with parents first. A join starts at the maximum parent finish, not their sum.',
        code: `tasks = [
    ("Import", 2, []),
    ("Check", 3, ["Import"]),
    ("Total", 2, ["Import"]),
    ("Publish", 1, ["Check", "Total"]),
]
end = {}
for name, minutes, parents in tasks:
    start = max((end[p] for p in parents), default=0)
    end[name] = start + minutes
    print(name, start, end[name])`,
        expected: 'Import 0 2\nCheck 2 5\nTotal 2 4\nPublish 5 6',
        check: { q: 'With a one-minute Check, when does Publish finish?', options: ['Minute 4', 'Minute 5', 'Minute 6'], answer: 1, why: 'Total now finishes last at minute 4. Publication adds one minute.' },
      },
      {
        title: 'Budget the retries',
        task: 'Probe a file that opens five minutes after the hour. Run once, then change the delay to four minutes and compare how many probes you need.',
        hint: 'Each unsuccessful probe costs a minute before the delay begins. The initial attempt does not use a retry.',
        code: `retries, delay = 2, 2
minute = 0
for attempt in range(1, retries + 2):
    ready = minute >= 5
    print(attempt, f"09:{minute:02d}", "open" if ready else "closed")
    if ready:
        break
    minute += 1 + delay`,
        expected: '1 09:00 closed\n2 09:03 closed\n3 09:06 open',
        check: { q: 'With a four-minute delay, which attempt first sees the file?', options: ['The second, at 09:05', 'The third, at 09:10', 'None'], answer: 0, why: 'One minute probing plus four minutes waiting reaches the opening time exactly.' },
      },
      {
        title: 'Replay a missing hour twice',
        task: `Rebuild ${city}’s 08:00 summary from a tiny archive. Run the repair twice and check that the 09:00 receipt stays out. Then change < to <= at the upper bound.`,
        hint: 'Use minutes since midnight for one UTC day. Store the replacement by city and start minute, not by attempt number.',
        code: `# minute, receipt, delivered revenue
archive = [(539, "${id}", ${receiptNet}), (540, "NEXT", 250)]
reports = {}
for attempt in range(2):
    start = 8 * 60
    values = [net for t, receipt, net in archive if start <= t < start + 60]
    reports[(${JSON.stringify(city)}, start)] = sum(values)
    print(len(reports), sum(reports.values()))`,
        expected: `1 ${receiptNet}\n1 ${receiptNet}`,
        check: { q: 'With an inclusive end, what changes?', options: ['Two summary keys appear', 'The first receipt is lost', 'One key remains but its total rises by ₹250'], answer: 2, why: 'The key still prevents duplicate writes, but it cannot correct a window that includes the next hour’s first receipt.' },
      },
    ],
    game: {
      title: 'Cleared for takeoff?',
      rules: 'You have the radio for one shift. Choose one instruction at each checkpoint, from drawing the plan to repairing yesterday’s log.',
      rounds: [
        { q: 'Planning desk: Load waits for Publish, which waits for Load. Your call?', options: ['Assign more workers', 'Remove the backward dependency', 'Schedule every minute'], answer: 1, why: 'A cycle leaves neither task able to go first.' },
        { q: 'Clock desk: It’s 09:00 UTC. Which hourly data interval just closed?', options: ['08:00–09:00', '09:00–10:00', '09:00–09:59'], answer: 0, why: 'The interval closes at its exclusive end.' },
        { q: 'Import failed at 09:01. The file opens at 09:05. You have one retry. Shortest safe delay?', options: ['One minute', 'Three minutes', 'Four minutes'], answer: 2, why: 'The retry clock starts at 09:01. Four minutes reaches 09:05.' },
        { q: 'Load has landed. Check needs three minutes, Total needs two. Two workers are free. Fastest safe plan?', options: ['Run Check then Total', 'Launch both and wait for both', 'Publish after the first finish'], answer: 1, why: 'Both branches read the same input independently. A join protects the report.' },
        { q: 'Radio silence after COMMIT. How do you resend safely?', options: ['Replace by city and hour', 'Append with a new ID', 'Increment the stored total'], answer: 0, why: 'Replacement tolerates a lost acknowledgement without adding revenue twice.' },
        { q: 'Night shift: Tuesday’s 14:00 run never happened. The archive is ready. Your instruction?', options: ['Retry the current task', 'Copy today’s total', 'Backfill Tuesday’s missing interval'], answer: 2, why: 'Create a historical run for the gap and use its own data bounds.' },
      ],
    },
    simulator: tower(order, net),
  };
}

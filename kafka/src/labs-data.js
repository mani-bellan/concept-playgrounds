// The hands-on labs in labs/. Each check.py prints its code when the lab passes against a real broker.
// Keep codes in sync with labs/check.py (tests/ checks this).

export const labs = [
  { id: 0, title: "Open the kitchen", minutes: 10, file: "lab0_setup.py", code: "KK0-OVEN-ON", does: "Start a Confluent Kafka broker in Docker and create the <code>orders</code> topic with Python's AdminClient." },
  { id: 1, title: "First orders, then a replay", minutes: 15, file: "lab1_log.py", code: "KK1-REPLAY", does: "Produce 10 orders, read them with a consumer group, see that a second read gets nothing new, then replay from offset 5." },
  { id: 2, title: "Keep each order in order", minutes: 15, file: "lab2_keys.py", code: "KK2-SAME-LANE", does: "Send created, paid, and delivered events keyed by order ID, and check each order lands in one partition, exactly where the simulator said." },
  { id: 3, title: "Share the work", minutes: 15, file: "lab3_groups.py", code: "KK3-FOUR-SORTERS", does: "Start three consumers in one group and one in another. Watch how 4 partitions are split, and that the second group gets everything." },
  { id: 4, title: "Charge once, even after a crash", minutes: 20, file: "lab4_payments.py", code: "KK4-ONCE-ONLY", does: "Build a payments consumer with manual commits and an idempotent charge. The check kills it mid-batch and restarts it; every order must be charged exactly once." },
];

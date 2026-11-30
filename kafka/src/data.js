// Content for the warm-up and the incidents. Every number here is checked in tests/.
// The startup: QuickBite, a food-delivery app. You just joined its data team.

export const warmup = {
  apps: [
    { id: "kitchen", name: "Kitchen screen", note: "shows new orders to cooks" },
    { id: "billing", name: "Billing", note: "charges the card" },
    { id: "analytics", name: "Analytics", note: "loads the warehouse" },
  ],
  guess: {
    q: "Analytics goes down for 10 minutes during lunch. What happens to the orders placed meanwhile?",
    options: ["They are lost for Analytics", "The app retries until Analytics is back", "They wait in the log; Analytics catches up from its bookmark", "Billing forwards them later"],
    answer: 2,
    explain: "Kafka keeps every order in the log whether anyone has read it or not. Each app keeps its own bookmark, called an offset, so Analytics picks up exactly where it stopped. Try it below: take Analytics down, place orders, then bring it back.",
  },
};

const restaurant = { "o-1041": "r-dosa-corner", "o-1043": "r-dosa-corner", "o-1049": "r-dosa-corner", "o-1042": "r-biryani-house" };
const steps = ["created", "paid", "delivered"];
// Events arrive interleaved, the way a busy app sends them.
const orderEvents = steps.flatMap((type) => Object.keys(restaurant).map((order) => ({ order, type, restaurant: restaurant[order] })));

export const incidents = [
  {
    id: "01",
    chapter: 2,
    sim: "replay",
    title: "The bad deploy",
    story: "A bug in the warehouse loader mangled every order from offset <b>5</b> onward. The fix is out. How do you reload the bad orders?",
    guess: {
      q: "The loader already read all 12 orders. Are they still in Kafka?",
      options: ["No, reading removes them", "Yes, until the retention period ends", "Only the ones that failed", "Only the latest one"],
      answer: 1,
      explain: "Reading never deletes. Messages stay until the topic's retention runs out (7 days by default), so you can move the loader's offset back and read them again.",
    },
    hint: "Messages before offset 5 were loaded correctly. Reading them again would load them twice.",
    size: 12,
    badFrom: 5,
    win: "Replayed offsets 5 to 11, and nothing else. In real life you'd stop the loader and run: <code>kafka-consumer-groups --bootstrap-server localhost:9092 --group warehouse-loader --topic orders:0 --reset-offsets --to-offset 5 --execute</code>",
    python: `# Move one consumer back to offset 5 and read from there
from confluent_kafka import Consumer, TopicPartition

c = Consumer({"bootstrap.servers": "localhost:9092",
              "group.id": "warehouse-loader"})
c.assign([TopicPartition("orders", 0, 5)])   # partition 0, offset 5
while (msg := c.poll(1.0)) is not None:
    load_into_warehouse(msg.value())
    c.commit(msg)`,
  },
  {
    id: "02",
    chapter: 3,
    sim: "keys",
    title: "Refund before payment",
    story: "Support sees orders marked <b>delivered</b> before they were <b>paid</b>. The <code>order-events</code> topic has 3 partitions. Pick a message key that fixes it without overloading one partition.",
    guess: {
      q: "The producer sends events with no key. Why can 'delivered' be processed before 'paid'?",
      options: ["Kafka shuffles messages inside a partition", "Events for one order land in different partitions, and order is only kept within a partition", "The consumer is too slow", "Retention deleted the paid event"],
      answer: 1,
      explain: "Kafka keeps order within a partition, never across partitions. With no key, an order's three events can land in three partitions and be read in any order.",
    },
    hint: "Messages with the same key always go to the same partition. Which field is the same for all three events of one order, but differs between orders?",
    partitions: 3,
    events: orderEvents,
    keys: [
      { id: "none", label: "No key", of: () => null },
      { id: "type", label: "Event type", of: (e) => e.type },
      { id: "restaurant", label: "Restaurant ID", of: (e) => e.restaurant },
      { id: "order", label: "Order ID", of: (e) => e.order },
    ],
    start: "none",
    maxShare: 0.6,
    win: "Every order's events share a partition, so they are read in order, and no partition carries more than 60% of the traffic.",
    python: `producer.produce(
    "order-events",
    key=event["order_id"],          # same order -> same partition -> in order
    value=json.dumps(event),
)`,
  },
  {
    id: "03",
    chapter: 3,
    sim: "rehash",
    title: "Four is not three",
    story: "To speed things up, a teammate grew <code>orders</code> from <b>3</b> to <b>4</b> partitions. Since then, a few orders show their events out of order. Find the orders whose partition changed.",
    guess: {
      q: "After going from 3 to 4 partitions, how many of these 8 order keys map to a different partition?",
      options: ["None: a key always keeps its partition", "One or two", "More than half", "All of them"],
      answer: 2,
      explain: "The partition is hash(key) mod the partition count. Change the count and most keys move: from 3 to 4 partitions, about 3 in 4 keys land somewhere new. Older events stay in the old partition, newer ones go to the new one, and ordering across the two breaks.",
    },
    hint: "Compare each key's partition with 3 partitions and with 4 partitions. Click every key whose number changed.",
    keys: ["o-1001", "o-1002", "o-1003", "o-1004", "o-1005", "o-1006", "o-1007", "o-1008"],
    from: 3,
    to: 4,
    win: "Those orders had events in two partitions around the change. Plan partition counts up front, or create a new topic and migrate, when per-key order matters.",
    python: `# The Python client's default partitioner, worked out by hand
import zlib
partition = zlib.crc32(b"o-1002") % 4   # was % 3 before the change`,
  },
  {
    id: "04",
    chapter: 4,
    sim: "groups",
    title: "Dinner rush",
    story: "At 8 PM, orders arrive at <b>6 per second</b> across 4 partitions. Each kitchen-screen consumer can handle <b>2 per second</b>. Lag is climbing and food is going cold.",
    guess: {
      q: "How many consumers in the group do you need before lag stops growing?",
      options: ["2", "3", "4", "6"],
      answer: 2,
      explain: "Three consumers have exactly 6 per second of capacity, but 4 partitions split 2, 1, 1. The consumer with 2 partitions gets 3 per second and falls behind. With 4 consumers, each owns one partition at 1.5 per second.",
    },
    hint: "A partition is read by only one consumer in a group. Look at which consumer owns the most partitions.",
    rate: 6,
    capacity: 2,
    partitions: 4,
    start: { consumers: 1 },
    controls: { consumers: [1, 6] },
    goal: (r, s) => r.keepsUp && s.consumers === 4,
    goalText: "Keep up with the fewest consumers.",
    win: "Every partition has an owner with enough capacity, and nobody is idle.",
    python: `# Start this same script 4 times: same group.id = one team sharing the work
c = Consumer({"bootstrap.servers": "localhost:9092",
              "group.id": "kitchen-screen"})
c.subscribe(["orders"])`,
  },
  {
    id: "05",
    chapter: 4,
    sim: "groups",
    title: "Eight pods, half asleep",
    story: "Orders grew to <b>12 per second</b>. The team scaled the consumer to <b>8 pods</b>, at 2 per second each, but lag still grows. Fix the setup so it keeps up with no idle pods.",
    guess: {
      q: "Why didn't scaling from 4 to 8 consumers help?",
      options: ["The broker is too slow", "Only 4 can work: a group can't use more consumers than the topic has partitions", "The consumers need a bigger batch size", "Kafka limits each group to 4 consumers"],
      answer: 1,
      explain: "Each partition goes to exactly one consumer in the group. With 4 partitions, 4 pods work and 4 sit idle. The partition count caps how far one group can scale.",
    },
    hint: "You can change partitions too. You need at least 12 ÷ 2 = 6 consumers working, and every working consumer needs a partition.",
    rate: 12,
    capacity: 2,
    start: { consumers: 8, partitions: 4 },
    controls: { consumers: [1, 12], partitions: [4, 6, 8, 12] },
    goal: (r) => r.keepsUp && r.idle.length === 0,
    goalText: "Keep up with no idle consumers.",
    win: "Enough partitions for every pod, and enough pods for the traffic. Remember Incident 03: adding partitions moves keys, so do it before per-key order matters, or plan for it.",
    python: `# Partitions can be added, never removed
from confluent_kafka.admin import AdminClient, NewPartitions
admin = AdminClient({"bootstrap.servers": "localhost:9092"})
admin.create_partitions([NewPartitions("orders", 6)])`,
  },
  {
    id: "06",
    chapter: 4,
    sim: "teams",
    title: "Copy-paste config",
    story: "Since Analytics launched its new consumer, the Fraud team says it only sees about half of all orders. Both read <code>orders</code> (4 partitions). Fraud runs 2 consumers, Analytics runs 1.",
    guess: {
      q: "What went wrong?",
      options: ["Analytics deletes messages after reading", "Analytics copied Fraud's group.id, so they share the partitions", "The topic needs more partitions", "Fraud's consumers crashed"],
      answer: 1,
      explain: "Consumers with the same group.id split the partitions between them, as one team. Analytics joined Fraud's group and took some partitions away. Each app needs its own group.id to get every message.",
    },
    hint: "Within a group, every message goes to one consumer. Across groups, every group gets every message.",
    partitions: 4,
    orders: ["o-1001", "o-1002", "o-1003", "o-1004", "o-1005", "o-1006", "o-1007", "o-1008", "o-1009", "o-1010", "o-1011", "o-1012"],
    members: [
      { id: "analytics-1", app: "Analytics" },
      { id: "fraud-1", app: "Fraud" },
      { id: "fraud-2", app: "Fraud" },
    ],
    start: "fraud",
    win: "Two groups, and each one reads all 12 orders independently, with its own offsets.",
    python: `fraud     = Consumer({"bootstrap.servers": "localhost:9092", "group.id": "fraud"})
analytics = Consumer({"bootstrap.servers": "localhost:9092", "group.id": "analytics"})`,
  },
  {
    id: "07",
    chapter: 5,
    sim: "reset",
    title: "The empty dashboard",
    story: "A new revenue dashboard went live with a fresh consumer group, <code>dashboard-v2</code>. The topic already holds <b>12</b> orders from this morning, and <b>3</b> more arrived after launch. The dashboard shows 3.",
    guess: {
      q: "Why does the dashboard show only the 3 newest orders?",
      options: ["The 12 older orders expired", "A new group with no saved offset starts at the end by default", "The dashboard filters by time", "The consumer crashed and restarted"],
      answer: 1,
      explain: "A group with no committed offset follows auto.offset.reset. The Python client's default is latest, so a brand-new group skips everything already in the topic.",
    },
    hint: "Look for the setting that decides where a group with no saved offset starts.",
    history: 12,
    fresh: 3,
    start: "latest",
    win: "The dashboard read all 15. Note that auto.offset.reset only applies when the group has no committed offset. Once dashboard-v2 has committed, changing it does nothing; you'd reset the offsets instead.",
    python: `c = Consumer({"bootstrap.servers": "localhost:9092",
              "group.id": "dashboard-v2",
              "auto.offset.reset": "earliest"})   # default is "latest"`,
  },
  {
    id: "08",
    chapter: 5,
    sim: "payments",
    title: "Charged twice",
    story: "The payments consumer charges a card for each order and commits offsets every <b>3</b> orders. During a deploy it was killed right after charging order <b>5</b>. Customers complain about double charges.",
    guess: {
      q: "Which delivery guarantee is this consumer giving?",
      options: ["At most once", "At least once", "Exactly once", "No guarantee at all"],
      answer: 1,
      explain: "It charges first and commits later, so nothing is lost, but anything charged after the last commit is charged again on restart. That's at least once. Committing first would be at most once: no duplicates, but you can lose orders.",
    },
    hint: "Committing before processing loses orders on a crash. Committing after processing repeats them. One more switch makes repeats harmless.",
    n: 9,
    batch: 3,
    crashAt: 5,
    start: { commit: "after", idempotent: false },
    win: "Commit after processing, and make the charge idempotent (skip an order ID you've already charged). Every order is charged exactly once, even through a crash. For Kafka-to-Kafka pipelines, Kafka transactions give the same effect.",
    python: `c = Consumer({"bootstrap.servers": "localhost:9092",
              "group.id": "payments",
              "enable.auto.commit": False})
c.subscribe(["orders"])
while True:
    msg = c.poll(1.0)
    if msg is None: continue
    order = json.loads(msg.value())
    if not already_charged(order["id"]):   # idempotent: look it up first
        charge(order)
    c.commit(msg)                          # commit only after the work is done`,
  },
];

export const glossary = [
  ["Event", "A record that something happened: order placed, payment taken. Kafka stores events as messages with a key, a value, and a timestamp."],
  ["Topic", "A named stream of events, such as orders. Think of a table that only ever gets new rows appended."],
  ["Partition", "A topic is split into partitions so many machines and consumers can work in parallel. Order is kept within a partition."],
  ["Offset", "A message's position in its partition: 0, 1, 2… Consumers save the offset they've reached."],
  ["Broker", "A Kafka server. A cluster is several brokers sharing the partitions."],
  ["Producer", "Code that writes events to a topic."],
  ["Consumer", "Code that reads events from a topic."],
  ["Consumer group", "Consumers sharing one group.id. They split the partitions between them; each group reads every message once."],
  ["Lag", "How far a group is behind: the newest offset minus the offset the group has committed."],
  ["Key", "Optional part of a message. Messages with the same key go to the same partition, so they stay in order."],
  ["Commit", "Saving a group's offset in Kafka so it resumes from there after a restart."],
  ["Retention", "How long Kafka keeps messages, 7 days by default, whether or not anyone read them."],
  ["Rebalance", "Reassigning partitions when a consumer joins or leaves a group."],
  ["KRaft", "How Kafka manages its own cluster metadata since version 3.3 (production-ready), replacing ZooKeeper. The labs run a KRaft broker."],
];

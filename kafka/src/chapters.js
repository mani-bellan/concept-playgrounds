// Course chapters. Each pairs a short lesson with incidents to practise in the browser
// and a lab to run against real Kafka on your machine.
// video: a YouTube video ID once recorded (see videos/SCRIPTS.md); until then the chapter
// links Confluent's free course page on the same topic.

const SRC = {
  kafka: ["Apache Kafka documentation", "https://kafka.apache.org/documentation/"],
  librdkafka: ["librdkafka configuration (the engine of confluent-kafka)", "https://github.com/confluentinc/librdkafka/blob/master/CONFIGURATION.md"],
  python: ["confluent-kafka Python client", "https://docs.confluent.io/kafka-clients/python/current/overview.html"],
};

export const chapters = [
  {
    title: "Why Kafka: one log instead of a web of calls",
    minutes: 5,
    warmup: true,
    journey: true,
    incidents: [],
    lab: 0,
    video: null,
    learn: ["Confluent Kafka 101: Events", "https://developer.confluent.io/courses/apache-kafka/events/"],
    lesson: "Without Kafka, every app that cares about an order has to be called by the app that took it. Add a new app and you change the old one. Kafka flips this: the ordering app writes each order once, as an event, to a log. Any number of apps read that log at their own pace, and each remembers how far it has read.",
    everyday: "A shared notebook at the counter. Waiters write each order on the next line. The kitchen, the cashier, and the manager each keep their own bookmark. Nobody tears pages out, and a cashier back from a break just reads on from the bookmark.",
    data: "Instead of nightly extracts from the orders database to the warehouse, fraud, and search teams, the orders service publishes to one <code>orders</code> topic. The warehouse loader, the fraud model, and the search indexer each consume it, and a new team can join next month without asking anyone to change code.",
    takeaway: "Producers write events once. Consumers read independently. The log keeps events whether or not anyone has read them.",
    quiz: [
      { q: "A new team wants every order event. What has to change in the orders service?", options: ["A new API call to the team", "Nothing: the team starts a consumer on the topic", "A copy of the topic for the team", "A new database table"], answer: 1 },
      { q: "What does a Kafka consumer remember so it can resume after a restart?", options: ["The last message's text", "Its offset: how far it has read", "Nothing; it starts over", "The producer's address"], answer: 1 },
    ],
    sources: [SRC.kafka],
  },
  {
    title: "Topics, the log, and offsets",
    minutes: 6,
    incidents: ["01"],
    lab: 1,
    video: null,
    learn: ["Confluent Kafka 101: Topics", "https://developer.confluent.io/courses/apache-kafka/topics/"],
    lesson: "A topic is an append-only log: new messages go on the end and are never edited. Each message gets an offset, its position in the log. Reading doesn't remove anything; messages stay until the topic's retention runs out, 7 days by default. A consumer group commits the offset it has reached, so it can stop, restart, or even move back and replay.",
    everyday: "A bank statement. New transactions are added at the bottom, old ones are never rewritten, and you can reread last week's lines whenever you like.",
    data: "Think of a topic as an insert-only table with a row number. Bug in your loader? Fix it, move the loader's offset back to where the bug started, and reload just those rows. No need to ask the source system to resend anything.",
    takeaway: "Append only, read many times, replay by moving the offset.",
    quiz: [
      { q: "The warehouse loader read offsets 0 to 99 yesterday. What happens to those messages?", options: ["They are deleted", "They stay until retention removes them", "They move to an archive topic", "They are marked read and hidden"], answer: 1 },
      { q: "How do you reprocess messages from offset 40 for one consumer group?", options: ["Ask the producer to resend them", "Reset the group's offset to 40", "Create a new topic", "Restart the broker"], answer: 1 },
    ],
    sources: [SRC.kafka, ["kafka-consumer-groups: resetting offsets", "https://docs.confluent.io/kafka/operations-tools/kafka-tools.html#kafka-consumer-groups-sh"]],
  },
  {
    title: "Partitions and keys",
    minutes: 7,
    journey: true,
    incidents: ["02", "03"],
    lab: 2,
    video: null,
    learn: ["Confluent Kafka 101: Partitioning", "https://developer.confluent.io/courses/apache-kafka/partitions/"],
    lesson: "A topic is split into partitions, so it can be spread over brokers and read by many consumers at once. Kafka keeps order within a partition, never across partitions. The message key decides the partition: the Python client hashes the key with CRC-32 and takes it modulo the partition count, so the same key always lands in the same partition, as long as the partition count doesn't change.",
    everyday: "Checkout lanes. Each lane serves people in order, but someone in lane 3 can finish before someone who queued earlier in lane 1. If a family must pay together, they join the same lane.",
    data: "Key order events by <code>order_id</code> and each order's created, paid, and delivered events stay in order. Key by something lopsided, like a city where 70% of orders come from, and one partition gets most of the traffic. Watch out: the Java client hashes keys with murmur2, so a Java producer and a Python producer put the same key in different partitions unless you set <code>partitioner: murmur2_random</code> in Python.",
    takeaway: "Pick a key that keeps related events together and spreads the load. Set the partition count with care: changing it moves keys.",
    quiz: [
      { q: "Which key keeps each customer's events in order and spreads load well?", options: ["No key", "Country", "customer_id", "Event type"], answer: 2 },
      { q: "You add partitions to a topic. What happens to existing keys?", options: ["Nothing changes", "Many keys map to a different partition from now on", "Old messages are moved to match", "Kafka refuses unless the topic is empty"], answer: 1 },
    ],
    sources: [SRC.kafka, SRC.librdkafka],
  },
  {
    title: "Consumer groups and lag",
    minutes: 7,
    incidents: ["04", "05", "06"],
    lab: 3,
    video: null,
    learn: ["Confluent Kafka 101: Consumers", "https://developer.confluent.io/courses/apache-kafka/consumers/"],
    lesson: "Consumers that share a <code>group.id</code> form a group and split the topic's partitions: each partition is read by exactly one consumer in the group. Add consumers to go faster, up to the number of partitions; any more sit idle. Different groups don't affect each other: each gets every message. Lag is how far a group is behind: the newest offset minus its committed offset. When consumers join or leave, the group rebalances and hands partitions out again.",
    everyday: "A team sorting mail by bins. Four bins, four sorters: each takes a bin. A fifth sorter has nothing to do. Another team, in another room, gets its own copy of every letter.",
    data: "Lag is the number to put on your dashboard. Growing lag means consumers can't keep up: add consumers if there are spare partitions, add partitions if not, or make processing faster. A new pipeline that reuses another team's <code>group.id</code> silently steals half their data.",
    takeaway: "Same group: share the work. Different groups: each get everything. Partitions cap a group's parallelism.",
    quiz: [
      { q: "A topic has 6 partitions. Your group has 8 consumers. How many are idle?", options: ["0", "2", "6", "8"], answer: 1 },
      { q: "Lag on your group is climbing steadily all evening. What does that tell you?", options: ["The broker is losing messages", "Consumers process slower than producers write", "Retention is too short", "The topic has too many partitions"], answer: 1 },
    ],
    sources: [SRC.kafka, SRC.librdkafka, ["Confluent: consumer group protocol", "https://developer.confluent.io/courses/architecture/consumer-group-protocol/"]],
  },
  {
    title: "Offsets and delivery guarantees",
    minutes: 8,
    incidents: ["07", "08"],
    lab: 4,
    video: null,
    learn: ["Confluent: transactions and exactly-once", "https://developer.confluent.io/courses/architecture/transactions/"],
    lesson: "Where a consumer starts depends on its group's committed offset. A brand-new group has none, so <code>auto.offset.reset</code> decides: <code>latest</code> (the Python client's default) skips history, <code>earliest</code> reads it all. When you commit decides your guarantee. Commit before processing and a crash loses messages: at most once. Commit after processing and a crash repeats some: at least once. Make processing idempotent, so a repeat changes nothing, and at least once becomes effectively exactly once. By default the client auto-commits every 5 seconds in the background, which can lose or repeat work on a crash, so for anything that matters, turn it off and commit yourself.",
    everyday: "Ticking a to-do list. Tick before doing the task and a phone call can make you skip it. Tick after and you might do it twice. If the task is 'make sure the door is locked', doing it twice is harmless.",
    data: "Write to your warehouse with a MERGE or upsert on the order ID instead of a plain INSERT, and replays and retries can't create duplicates. Within Kafka (read a topic, write a topic), the idempotent producer and transactions give exactly once without extra work.",
    takeaway: "Commit after the work is done, and make the work safe to repeat.",
    quiz: [
      { q: "A new consumer group should load all history. What do you set?", options: ["enable.auto.commit=false", "auto.offset.reset=earliest", "A new topic", "More partitions"], answer: 1 },
      { q: "Your consumer commits after writing to the warehouse. What protects you from duplicates after a crash?", options: ["Nothing can", "Writing with an upsert keyed on order ID", "Committing more often", "Using more partitions"], answer: 1 },
    ],
    sources: [SRC.librdkafka, SRC.python, ["Confluent: transactions", "https://developer.confluent.io/courses/architecture/transactions/"]],
  },
];

export const QUIZ_COUNT = chapters.reduce((n, c) => n + c.quiz.length, 0);

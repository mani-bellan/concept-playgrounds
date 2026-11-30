"""Shared helpers for the Kafka Kitchen labs. You don't need to edit this file."""
import time

from confluent_kafka import KafkaException
from confluent_kafka.admin import AdminClient, NewTopic

BOOTSTRAP = "localhost:9092"


def admin():
    return AdminClient({"bootstrap.servers": BOOTSTRAP})


def require_kafka():
    """Fail early, with a friendly message, when the broker isn't running."""
    try:
        admin().list_topics(timeout=5)
    except KafkaException:
        raise SystemExit(
            f"Can't reach Kafka on {BOOTSTRAP}.\n"
            "Is Docker running? Start the broker from the labs folder with:\n"
            "    docker compose up -d --wait"
        )


def fresh_topic(name, partitions):
    """Delete the topic if it exists, then create it empty with this many partitions."""
    a = admin()
    if name in a.list_topics(timeout=10).topics:
        a.delete_topics([name])[name].result()
        while name in a.list_topics(timeout=10).topics:
            time.sleep(0.2)
    for _ in range(50):  # the broker can take a moment to forget a deleted topic
        try:
            a.create_topics([NewTopic(name, partitions, 1)])[name].result()
            return
        except KafkaException as e:
            if "already exists" not in str(e) and "marked for deletion" not in str(e):
                raise
            time.sleep(0.2)
    raise RuntimeError(f"Couldn't recreate topic {name}")


def messages(consumer, idle=3.0, first_wait=20.0):
    """Yield messages until none arrive for `idle` seconds.

    Waits up to `first_wait` seconds for the first message, because joining a
    consumer group takes a few seconds.
    """
    deadline = time.time() + first_wait
    while True:
        msg = consumer.poll(0.5)
        if msg is None:
            if time.time() > deadline:
                return
            continue
        if msg.error():
            raise KafkaException(msg.error())
        deadline = time.time() + idle
        yield msg

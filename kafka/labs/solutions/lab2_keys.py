"""Lab 2: keep each order in order.

Goal: send created, paid, and delivered events with the order ID as the message key,
so all events for one order land in the same partition and stay in order.

Run it:   python lab2_keys.py
Check it: python check.py 2
"""
import json

from confluent_kafka import Producer

from kitchen import BOOTSTRAP, fresh_topic, require_kafka

TOPIC = "lab2-order-events"  # 3 partitions


def send_events(producer: Producer, topic, events):
    """Send each event (a dict with an "order_id") keyed by its order ID."""
    for event in events:
        producer.produce(topic, key=event["order_id"], value=json.dumps(event))
    producer.flush()


if __name__ == "__main__":
    require_kafka()
    fresh_topic(TOPIC, 3)
    events = [{"order_id": o, "type": t} for t in ("created", "paid", "delivered") for o in ("o-1041", "o-1042", "o-1043")]
    producer = Producer({"bootstrap.servers": BOOTSTRAP})
    send_events(producer, TOPIC, events)
    print("Sent", len(events), "events. Now run: python check.py 2")

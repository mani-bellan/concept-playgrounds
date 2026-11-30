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
        # TODO 1: send the event as JSON, with the order ID as the key:
        #   producer.produce(topic, key=..., value=json.dumps(event))
        # The Python client hashes the key (CRC-32) to pick the partition,
        # so the same key always goes to the same partition.
        raise NotImplementedError("TODO 1 in send_events()")
    producer.flush()


if __name__ == "__main__":
    require_kafka()
    fresh_topic(TOPIC, 3)
    events = [{"order_id": o, "type": t} for t in ("created", "paid", "delivered") for o in ("o-1041", "o-1042", "o-1043")]
    send_events(Producer({"bootstrap.servers": BOOTSTRAP}), TOPIC, events)
    print("Sent", len(events), "events. Now run: python check.py 2")
    # See where they landed, from the command line:
    #   docker compose exec broker kafka-console-consumer --bootstrap-server broker:29092 \
    #     --topic lab2-order-events --from-beginning --property print.key=true --property print.partition=true

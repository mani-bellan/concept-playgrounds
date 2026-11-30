"""Lab 1: first orders, then a replay.

Goal: write orders to a topic, read them with a consumer group, see that a group
only reads what's new, then replay from an earlier offset.

Run it:   python lab1_log.py
Check it: python check.py 1
"""
import json

from confluent_kafka import Consumer, Producer, TopicPartition

from kitchen import BOOTSTRAP, fresh_topic, messages, require_kafka

TOPIC = "lab1-orders"  # one partition, so offsets are easy to follow


def produce_orders(producer: Producer, topic, orders):
    """Send each order (a dict) as a JSON message, then wait until all are delivered."""
    for order in orders:
        # TODO 1: send the order as JSON:  producer.produce(topic, value=json.dumps(order))
        raise NotImplementedError("TODO 1 in produce_orders()")
    # produce() only queues the message. flush() waits until Kafka has them all.
    producer.flush()


def read_new(topic, group_id):
    """Read every message this group hasn't read yet. Returns [(offset, order), ...]."""
    consumer = Consumer({
        "bootstrap.servers": BOOTSTRAP,
        # TODO 2: add the group.id, so Kafka remembers how far this group has read.
        # TODO 3: a brand-new group should start at the beginning, not the end:
        #         "auto.offset.reset": "earliest"
        "enable.auto.commit": False,  # we commit ourselves, below
    })
    consumer.subscribe([topic])
    out = [(m.offset(), json.loads(m.value())) for m in messages(consumer)]
    if out:
        # TODO 4: save how far this group has read:  consumer.commit(asynchronous=False)
        pass
    consumer.close()
    return out


def replay(topic, offset):
    """Read partition 0 again from `offset` to the end. Returns [(offset, order), ...]."""
    consumer = Consumer({"bootstrap.servers": BOOTSTRAP, "group.id": "lab1-replay", "enable.auto.commit": False})
    # TODO 5: instead of subscribe(), assign partition 0 starting at `offset`:
    #         consumer.assign([TopicPartition(topic, 0, offset)])
    out = [(m.offset(), json.loads(m.value())) for m in messages(consumer)]
    consumer.close()
    return out


if __name__ == "__main__":
    require_kafka()
    fresh_topic(TOPIC, 1)
    produce_orders(Producer({"bootstrap.servers": BOOTSTRAP}), TOPIC, [{"id": f"o-{1000 + i}", "amount": 100 + i} for i in range(10)])
    print("First read: ", read_new(TOPIC, "warehouse-loader"))
    print("Second read:", read_new(TOPIC, "warehouse-loader"), "<- nothing new for this group")
    print("Replay from 5:", replay(TOPIC, 5))

"""Lab 3: share the work.

Goal: see how consumers in one group split a topic's partitions, and that a
second group gets every message.

Try it live, in separate terminals:
    python lab3_groups.py produce            # creates the topic and sends 12 orders
    python lab3_groups.py consume kitchen    # run this in 2 or 3 terminals
    python lab3_groups.py consume analytics  # a different group gets everything
Stop a kitchen consumer with Ctrl+C and watch the others take over its partitions.

Check it: python check.py 3
"""
import json
import sys

from confluent_kafka import Consumer, Producer

from kitchen import BOOTSTRAP, fresh_topic, require_kafka

TOPIC = "lab3-orders"  # 4 partitions


def make_consumer(group_id, name):
    """A consumer that joins `group_id` and reads from the beginning if the group is new."""
    return Consumer({
        "bootstrap.servers": BOOTSTRAP,
        "client.id": name,  # shows up in logs and kafka-consumer-groups output
        # TODO 1: join the group: "group.id": group_id
        # TODO 2: a new group should read from the beginning: "auto.offset.reset": "earliest"
    })


if __name__ == "__main__":
    require_kafka()
    if sys.argv[1:2] == ["produce"]:
        fresh_topic(TOPIC, 4)
        p = Producer({"bootstrap.servers": BOOTSTRAP})
        for i in range(12):
            p.produce(TOPIC, key=f"o-{1001 + i}", value=json.dumps({"id": f"o-{1001 + i}"}))
        p.flush()
        print("Sent 12 orders to", TOPIC)
    else:
        group = sys.argv[2] if len(sys.argv) > 2 else "kitchen"
        c = make_consumer(group, f"{group}-{id(object()) % 1000}")
        c.subscribe([TOPIC], on_assign=lambda _, parts: print("Now own partitions:", [p.partition for p in parts]))
        print(f"Consuming as group '{group}'. Ctrl+C to stop.")
        try:
            while True:
                m = c.poll(1.0)
                if m and not m.error():
                    print(f"  partition {m.partition()} offset {m.offset()}: {m.key().decode()}")
        except KeyboardInterrupt:
            pass
        finally:
            c.close()  # leave the group cleanly, so the others rebalance at once

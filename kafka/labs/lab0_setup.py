"""Lab 0: open the kitchen.

Goal: connect to Kafka from Python and create the `orders` topic with 3 partitions.

Before you start, the broker must be running:  docker compose up -d --wait

Run it:   python lab0_setup.py
Check it: python check.py 0
"""
from confluent_kafka.admin import AdminClient, NewTopic

from kitchen import BOOTSTRAP, require_kafka


def create_orders_topic(admin: AdminClient):
    """Create a topic called "orders" with 3 partitions and a replication factor of 1."""
    # TODO 1: describe the topic.
    #   topic = NewTopic("orders", num_partitions=..., replication_factor=...)
    #   Replication factor 1 means one copy. That's all a single-broker cluster can hold.

    # TODO 2: ask the broker to create it, and wait for the answer.
    #   create_topics() returns a dict of {topic name: future}.
    #   Calling .result() on the future waits, and raises an error if it failed.
    #   futures = admin.create_topics([topic])
    #   futures["orders"].result()
    raise NotImplementedError("Fill in the TODOs in create_orders_topic()")


if __name__ == "__main__":
    require_kafka()
    admin = AdminClient({"bootstrap.servers": BOOTSTRAP})
    print("Connected. Brokers:", list(admin.list_topics(timeout=10).brokers.values()))
    create_orders_topic(admin)
    meta = admin.list_topics(timeout=10).topics["orders"]
    print(f"Created 'orders' with {len(meta.partitions)} partitions")
    # Try it from the command line too:
    #   docker compose exec broker kafka-topics --bootstrap-server broker:29092 --describe --topic orders

"""Lab 0: open the kitchen.

Goal: connect to Kafka from Python and create the `orders` topic with 3 partitions.

Run it:   python lab0_setup.py
Check it: python check.py 0
"""
from confluent_kafka.admin import AdminClient, NewTopic

from kitchen import BOOTSTRAP, require_kafka


def create_orders_topic(admin: AdminClient):
    """Create a topic called "orders" with 3 partitions and a replication factor of 1."""
    topic = NewTopic("orders", num_partitions=3, replication_factor=1)
    futures = admin.create_topics([topic])
    futures["orders"].result()  # wait until the broker confirms


if __name__ == "__main__":
    require_kafka()
    admin = AdminClient({"bootstrap.servers": BOOTSTRAP})
    print("Connected. Brokers:", list(admin.list_topics(timeout=10).brokers.values()))
    create_orders_topic(admin)
    meta = admin.list_topics(timeout=10).topics["orders"]
    print(f"Created 'orders' with {len(meta.partitions)} partitions")

"""Lab 4: charge once, even after a crash.

Goal: a payments consumer that never loses an order and never charges twice.
  1. Turn off auto-commit, so offsets are saved only when you say so.
  2. Make the charge idempotent: skip an order that's already in the ledger.
  3. Commit each message only after it has been charged.

The check crashes your consumer twice, once just before a charge and once just
after, restarts it, and counts how many times each card was charged.

Run it:   python lab4_payments.py
Check it: python check.py 4
"""
import json

from confluent_kafka import Consumer, Producer

from kitchen import BOOTSTRAP, fresh_topic, messages, require_kafka

TOPIC = "lab4-orders"


def consumer_config(group_id):
    return {
        "bootstrap.servers": BOOTSTRAP,
        "group.id": group_id,
        "auto.offset.reset": "earliest",
        # TODO 1: turn off auto-commit. By default the client commits every 5 seconds
        #         in the background, whether or not you've finished with the message.
        #         "enable.auto.commit": False,
    }


def charge_once(ledger, order, charge_card):
    """Charge the card unless this order is already in the ledger.

    `ledger` is a dict of {order id: amount}. In production it would be a table
    with the order ID as its primary key, written in the same transaction as the charge.
    """
    # TODO 2: if order["id"] is already in the ledger, return without charging.
    charge_card(order)
    ledger[order["id"]] = order["amount"]


def run(consumer, ledger, charge_card, after_charge):
    """Process orders until the topic is quiet."""
    consumer.subscribe([TOPIC])
    for msg in messages(consumer):
        order = json.loads(msg.value())
        # TODO 3: commit this message only after it has been charged. Move this line
        #         below after_charge(msg):
        consumer.commit(message=msg, asynchronous=False)
        charge_once(ledger, order, charge_card)
        after_charge(msg)  # the check uses this to crash at the worst moment; keep it right after the charge


if __name__ == "__main__":
    require_kafka()
    fresh_topic(TOPIC, 1)
    p = Producer({"bootstrap.servers": BOOTSTRAP})
    for i in range(1, 10):
        p.produce(TOPIC, value=json.dumps({"id": i, "amount": 100 * i}))
    p.flush()
    ledger = {}
    c = Consumer(consumer_config("payments"))
    run(c, ledger, charge_card=lambda o: print("charging order", o["id"]), after_charge=lambda m: None)
    c.close()
    print("Ledger:", ledger)

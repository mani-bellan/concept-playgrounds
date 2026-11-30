"""Check a Kafka Kitchen lab against the real broker and print its unlock code.

    python check.py 0            # check lab0_setup.py
    python check.py 3            # check lab3_groups.py
    python check.py 3 --solution # check the worked answer in solutions/ instead
"""
import argparse
import importlib.util
import json
import sys
import time
import traceback
import zlib
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from confluent_kafka import Consumer, Producer, TopicPartition  # noqa: E402

from kitchen import BOOTSTRAP, admin, fresh_topic, messages, require_kafka  # noqa: E402

LABS = {
    0: ("lab0_setup.py", "Open the kitchen", "KK0-OVEN-ON"),
    1: ("lab1_log.py", "First orders, then a replay", "KK1-REPLAY"),
    2: ("lab2_keys.py", "Keep each order in order", "KK2-SAME-LANE"),
    3: ("lab3_groups.py", "Share the work", "KK3-FOUR-SORTERS"),
    4: ("lab4_payments.py", "Charge once, even after a crash", "KK4-ONCE-ONLY"),
}


class Failed(Exception):
    pass


def ok(text):
    print(f"  ✓ {text}")


def expect(cond, good, bad):
    if not cond:
        raise Failed(bad)
    ok(good)


def run_id():
    return str(int(time.time() * 1000))


def check0(lab):
    a = admin()
    if "orders" in a.list_topics(timeout=10).topics:
        a.delete_topics(["orders"])["orders"].result()
        while "orders" in a.list_topics(timeout=10).topics:
            time.sleep(0.2)
    for _ in range(50):
        try:
            lab.create_orders_topic(a)
            break
        except Exception as e:  # the broker may still be forgetting the old topic
            if "marked for deletion" not in str(e) and "already exists" not in str(e):
                raise
            time.sleep(0.2)
    topics = a.list_topics(timeout=10).topics
    expect("orders" in topics, "Topic 'orders' exists", "No topic called 'orders' was created")
    n = len(topics["orders"].partitions)
    expect(n == 3, "It has 3 partitions", f"It has {n} partitions; the lab asks for 3")


def check1(lab):
    topic = "lab1-check-orders"
    group = f"lab1-check-{run_id()}"
    fresh_topic(topic, 1)
    orders = [{"id": f"o-{1000 + i}", "amount": 100 + i} for i in range(10)]
    lab.produce_orders(Producer({"bootstrap.servers": BOOTSTRAP}), topic, orders)
    first = lab.read_new(topic, group)
    expect([o for o, _ in first] == list(range(10)), "First read got offsets 0 to 9", f"First read got offsets {[o for o, _ in first]}; expected 0 to 9. Is auto.offset.reset set to earliest?")
    expect([v for _, v in first] == orders, "…with the 10 orders, in order", "The orders read back don't match the ones sent")
    second = lab.read_new(topic, group)
    expect(second == [], "Second read by the same group got nothing new: its offset was committed", f"Second read got {len(second)} messages again. Did you commit?")
    again = lab.replay(topic, 5)
    expect([o for o, _ in again] == [5, 6, 7, 8, 9], "Replay from offset 5 read 5 to 9", f"Replay read offsets {[o for o, _ in again]}; expected 5 to 9")


def check2(lab):
    topic = "lab2-check-events"
    fresh_topic(topic, 3)
    orders = [f"o-{1041 + i}" for i in range(6)]
    steps = ["created", "paid", "delivered"]
    events = [{"order_id": o, "type": t} for t in steps for o in orders]
    lab.send_events(Producer({"bootstrap.servers": BOOTSTRAP}), topic, events)
    c = Consumer({"bootstrap.servers": BOOTSTRAP, "group.id": f"lab2-check-{run_id()}", "enable.auto.commit": False})
    c.assign([TopicPartition(topic, p, 0) for p in range(3)])
    got = [(m.partition(), m.offset(), m.key().decode() if m.key() else None, json.loads(m.value())) for m in messages(c, idle=2.0)]
    c.close()
    expect(len(got) == len(events), f"All {len(events)} events arrived", f"{len(got)} of {len(events)} events arrived")
    expect(all(k == v["order_id"] for _, _, k, v in got), "Every event is keyed by its order ID", "Some events have no key, or a key that isn't the order ID")
    for o in orders:
        mine = sorted((off, p, v["type"]) for p, off, k, v in got if v["order_id"] == o)
        parts = {p for _, p, _ in mine}
        if len(parts) != 1:
            raise Failed(f"{o}'s events are spread over partitions {sorted(parts)}")
        if [t for *_, t in mine] != steps:
            raise Failed(f"{o}'s events are out of order: {[t for *_, t in mine]}")
    ok("Each order's events are in one partition, in order: created, paid, delivered")
    sim = all(p == zlib.crc32(k.encode()) % 3 for p, _, k, _ in got)
    expect(sim, "Every key landed where the simulator predicted: crc32(key) % 3", "A key landed somewhere the simulator didn't predict")
    for o in orders:
        p = next(p for p, _, k, _ in got if k == o)
        print(f"      {o} → partition {p}")


def check3(lab):
    topic = "lab3-check-orders"
    rid = run_id()
    fresh_topic(topic, 4)
    p = Producer({"bootstrap.servers": BOOTSTRAP})
    for i in range(12):
        p.produce(topic, key=f"o-{1001 + i}", value=json.dumps({"id": f"o-{1001 + i}"}))
    p.flush()
    kitchen = [lab.make_consumer(f"lab3-check-kitchen-{rid}", f"kitchen-{i}") for i in range(3)]
    analytics = lab.make_consumer(f"lab3-check-analytics-{rid}", "analytics-1")
    everyone = kitchen + [analytics]
    for c in everyone:
        c.subscribe([topic])
    seen = {id(c): set() for c in everyone}
    print("    Starting 3 kitchen consumers and 1 analytics consumer (this takes a few seconds)…")
    deadline = time.time() + 45
    settled_at = None
    while time.time() < deadline:
        for c in everyone:
            m = c.poll(0.1)
            if m is not None and not m.error():
                seen[id(c)].add(m.key().decode())
        kitchen_keys = set().union(*(seen[id(c)] for c in kitchen))
        sizes = sorted(len(c.assignment()) for c in kitchen)
        if len(kitchen_keys) == 12 and len(seen[id(analytics)]) == 12 and sizes == [1, 1, 2]:
            settled_at = settled_at or time.time()
            if time.time() - settled_at > 2:
                break
        else:
            settled_at = None
    owned = [sorted(tp.partition for tp in c.assignment()) for c in kitchen]
    for c in everyone:
        c.close()
    flat = [p for o in owned for p in o]
    expect(sorted(flat) == [0, 1, 2, 3], f"The kitchen group split 4 partitions between 3 consumers: {owned}", f"Kitchen consumers own {owned}. Did each consumer set the same group.id?")
    expect(sorted(map(len, owned)) == [1, 1, 2], "One consumer got 2 partitions, the others 1 each", f"Partition counts were {sorted(map(len, owned))}")
    expect(len(set().union(*(seen[id(c)] for c in kitchen))) == 12, "Together they read all 12 orders", "The kitchen group didn't read all 12 orders. Is auto.offset.reset earliest?")
    expect(len(seen[id(analytics)]) == 12, "The analytics group read all 12 on its own: groups don't share", "The analytics consumer didn't read all 12 orders")


class Crash(Exception):
    pass


def check4(lab):
    topic = lab.TOPIC
    cfg = lab.consumer_config("probe")
    auto = str(cfg.get("enable.auto.commit", True)).lower()
    expect(auto == "false", "Auto-commit is off", "enable.auto.commit is still on (the default). Turn it off in consumer_config()")
    expect(str(cfg.get("auto.offset.reset", "")).lower() in ("earliest", "smallest", "beginning"), "A new group starts from the beginning", "auto.offset.reset should be earliest")

    def scenario(name, crash_before):
        fresh_topic(topic, 1)
        prod = Producer({"bootstrap.servers": BOOTSTRAP})
        for i in range(1, 10):
            prod.produce(topic, value=json.dumps({"id": i, "amount": 100 * i}))
        prod.flush()
        group = f"lab4-check-{name}-{run_id()}"
        ledger, charges, crashed = {}, Counter(), []

        def charge_card(order):
            if crash_before and order["id"] == 5 and not crashed:
                crashed.append(5)
                raise Crash()
            charges[order["id"]] += 1

        def after_charge(msg):
            if not crash_before and json.loads(msg.value())["id"] == 5 and not crashed:
                crashed.append(5)
                raise Crash()

        c = Consumer(lab.consumer_config(group))
        try:
            lab.run(c, ledger, charge_card, after_charge)
        except Crash:
            pass
        finally:
            c.close()
        if not crashed:
            raise Failed("The consumer never reached order 5. Does run() call charge_once() and after_charge()?")
        c = Consumer(lab.consumer_config(group))  # restart
        lab.run(c, ledger, charge_card, after_charge)
        c.close()
        lost = [i for i in range(1, 10) if charges[i] == 0]
        twice = [i for i in range(1, 10) if charges[i] > 1]
        return lost, twice

    lost, twice = scenario("before", crash_before=True)
    expect(not lost, "Crash just before charging order 5: nothing lost after restart", f"Crash just before charging order 5: order(s) {lost} were never charged. Commit only after charging.")
    expect(not twice, "…and nothing charged twice", f"…but order(s) {twice} were charged twice")
    lost, twice = scenario("after", crash_before=False)
    expect(not twice, "Crash just after charging order 5: no double charge after restart", f"Crash just after charging order 5: order(s) {twice} were charged twice. Make charge_once() skip orders already in the ledger.")
    expect(not lost, "…and nothing lost", f"…but order(s) {lost} were never charged")


CHECKS = {0: check0, 1: check1, 2: check2, 3: check3, 4: check4}


def main():
    sys.stdout.reconfigure(line_buffering=True)  # keep our lines in order with tracebacks
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("lab", type=int, choices=sorted(LABS))
    ap.add_argument("--solution", action="store_true", help="check the worked answer in solutions/")
    args = ap.parse_args()
    file, title, code = LABS[args.lab]
    path = HERE / ("solutions" if args.solution else "") / file
    print(f"\nLab {args.lab}: {title}  ({path.relative_to(HERE)})\n")
    require_kafka()
    spec = importlib.util.spec_from_file_location(f"lab{args.lab}", path)
    lab = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(lab)
        CHECKS[args.lab](lab)
    except Failed as e:
        print(f"  ✗ {e}\n\nNot yet. Fix it and run the check again.")
        sys.exit(1)
    except NotImplementedError as e:
        print(f"  ✗ {e}\n\nFill in the TODOs in {file}, then run the check again.")
        sys.exit(1)
    except Exception:
        traceback.print_exc()
        print(f"\n  ✗ Your code raised the error above. Read the last line, fix {file}, and try again.")
        sys.exit(1)
    print(f"\n  Lab {args.lab} passed. Your unlock code: {code}\n  Paste it on the Labs page.\n")


if __name__ == "__main__":
    main()

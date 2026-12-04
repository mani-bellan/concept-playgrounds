"""Lab 1: read the Delta log.

Goal: make a Delta table with deletion vectors on, update one order and delete another, count the
actions in each JSON commit, find the deletion vector file, and time travel back to version 0.

Run it:   python lab1_delta_log.py
Check it: python check.py 1
"""
import json
from collections import Counter
from pathlib import Path

from lakehouse import LAKE, delta_spark, fresh, orders_df, tree


def create_table(df, path):
    """Write `df` as a Delta table partitioned by order_date, with deletion vectors turned on."""
    # TODO 1: like lab 0, plus .option("delta.enableDeletionVectors", "true") before .save()
    raise NotImplementedError("TODO 1 in create_table()")


def change_orders(spark, path):
    """Version 1: mark o-1002 delivered. Version 2: delete o-1005."""
    # TODO 2: two SQL statements, one commit each. A table at a path is named delta.`{path}`:
    #         spark.sql(f"UPDATE delta.`{path}` SET status = 'delivered' WHERE order_id = 'o-1002'")
    #         then a DELETE FROM ... WHERE order_id = 'o-1005'
    raise NotImplementedError("TODO 2 in change_orders()")


def actions_per_commit(path):
    """Return {version: Counter of action names} for every JSON commit in _delta_log/."""
    out = {}
    for commit in sorted((Path(path) / "_delta_log").glob("*.json")):
        # TODO 3: parse each line as in lab 0, and count the action names:
        #         out[int(commit.stem)] = Counter(<the action names>)
        raise NotImplementedError("TODO 3 in actions_per_commit()")
    return out


def read_version(spark, path, version):
    """Read the table as it was at `version`."""
    # TODO 4: spark.read.format("delta") with .option("versionAsOf", version), then .load(str(path))
    raise NotImplementedError("TODO 4 in read_version()")


if __name__ == "__main__":
    spark = delta_spark()
    table = fresh(LAKE / "lab1" / "orders")
    create_table(orders_df(spark), table)
    change_orders(spark, table)
    tree(table)
    for v, actions in actions_per_commit(table).items():
        print(f"version {v}: {dict(actions)}")
    print("Now:      ", sorted((r.order_id, r.status) for r in spark.read.format("delta").load(str(table)).collect()))
    print("Version 0:", sorted((r.order_id, r.status) for r in read_version(spark, table, 0).collect()))

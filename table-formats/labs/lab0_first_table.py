"""Lab 0: a folder vs a table.

Goal: write the same six orders twice, once as a plain folder of Parquet files and once as a
Delta table, and find the one thing that makes the second a table: its first commit.

Run it:   python lab0_first_table.py
Check it: python check.py 0
"""
import json
from pathlib import Path

from lakehouse import LAKE, delta_spark, fresh, orders_df, tree


def write_parquet_folder(df, path):
    """Write `df` as plain Parquet, one folder per order_date."""
    # TODO 1: df.write.partitionBy("order_date").parquet(str(path))
    raise NotImplementedError("TODO 1 in write_parquet_folder()")


def write_delta_table(df, path):
    """Write `df` as a Delta table, partitioned by order_date."""
    # TODO 2: the same, but with .format("delta") and .save(str(path)) instead of .parquet(...)
    raise NotImplementedError("TODO 2 in write_delta_table()")


def first_commit_actions(path):
    """Return the action names in the table's first commit, one per line, in order.

    Each line of a Delta commit is a JSON object with one key: the action, such as "add".
    """
    commit = Path(path) / "_delta_log" / "00000000000000000000.json"
    # TODO 3: for each non-empty line of commit.read_text(), json.loads() it and take its only key:
    #         next(iter(json.loads(line)))
    raise NotImplementedError("TODO 3 in first_commit_actions()")


if __name__ == "__main__":
    spark = delta_spark()
    df = orders_df(spark)
    folder, table = fresh(LAKE / "lab0" / "orders_parquet"), fresh(LAKE / "lab0" / "orders_delta")
    write_parquet_folder(df, folder)
    write_delta_table(df, table)
    tree(folder)
    tree(table)
    print("First commit:", first_commit_actions(table))

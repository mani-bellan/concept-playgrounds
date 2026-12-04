"""Lab 3: Hudi log files and compaction.

Goal: upsert into a merge-on-read Hudi table, find the log file and the deltacommit it wrote,
see the read-optimized view lag behind, then compact so base files catch up.

Run it:   python lab3_hudi_mor.py
Check it: python check.py 3
"""
from pathlib import Path

from lakehouse import LAKE, fresh, hudi_spark, orders_df, tree


def hudi_options():
    """Write options for a merge-on-read table keyed by order_id and partitioned by order_date."""
    return {
        "hoodie.table.name": "orders",
        "hoodie.datasource.write.table.type": "MERGE_ON_READ",
        "hoodie.datasource.write.recordkey.field": "order_id",
        "hoodie.datasource.write.partitionpath.field": "order_date",
        "hoodie.datasource.write.hive_style_partitioning": "true",
    }


def write(df, path, operation, extra=None):
    """Write `df` to the Hudi table at `path` with an operation such as "insert" or "upsert"."""
    opts = {**hudi_options(), "hoodie.datasource.write.operation": operation, **(extra or {})}
    df.write.format("hudi").options(**opts).mode("append").save(str(path))


def find_log_files(path):
    """Return the names of all Hudi log files under `path`, sorted.

    Log files are hidden (they start with a dot) and have '.log.' in the name, like
    .<fileId>_<instant>.log.1_<writeToken>. Skip .hoodie/: Hudi's own metadata table has log files too.
    """
    return sorted(p.name for p in Path(path).rglob(".*.log.*") if ".hoodie" not in p.relative_to(path).parts and not p.name.endswith(".crc"))


def read_optimized(spark, path):
    """Read only the base files: fast, but blind to changes still in log files."""
    return spark.read.format("hudi").option("hoodie.datasource.query.type", "read_optimized").load(str(path))


def compaction_options():
    """Extra write options that compact inline, after every deltacommit."""
    return {"hoodie.compact.inline": "true", "hoodie.compact.inline.max.delta.commits": "1"}


if __name__ == "__main__":
    spark = hudi_spark()
    table = fresh(LAKE / "lab3" / "orders")
    write(orders_df(spark), table, "insert")
    write(orders_df(spark, [("o-1002", "ravi", 240.0, "delivered", "2026-12-01")]), table, "upsert")
    tree(table)
    print("Log files:", find_log_files(table))
    status = lambda df: dict((r.order_id, r.status) for r in df.collect())["o-1002"]  # noqa: E731
    print("Snapshot query says o-1002 is:      ", status(spark.read.format("hudi").load(str(table))))
    print("Read-optimized query says o-1002 is:", status(read_optimized(spark, table)))
    write(orders_df(spark, [("o-1003", "mei", 90.0, "delivered", "2026-12-01")]), table, "upsert", compaction_options())
    print("After compaction, read-optimized says:", status(read_optimized(spark, table)))

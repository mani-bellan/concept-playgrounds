"""Lab 4: copy-on-write vs merge-on-read.

Goal: run the same small updates on a copy-on-write and a merge-on-read Hudi table, measure how
many bytes each wrote, and pick the right table type for two workloads.

Run it:   python lab4_cow_vs_mor.py
Check it: python check.py 4
"""
from pathlib import Path

from lakehouse import LAKE, fresh, hudi_spark, orders_df


def hudi_options(table_type):
    """Write options for a table keyed by order_id, partitioned by order_date, of `table_type`."""
    return {
        "hoodie.table.name": "orders",
        "hoodie.datasource.write.table.type": "COPY_ON_WRITE",  # TODO 1: use the table_type argument
        "hoodie.datasource.write.recordkey.field": "order_id",
        "hoodie.datasource.write.partitionpath.field": "order_date",
        "hoodie.datasource.write.hive_style_partitioning": "true",
    }


def sizes(path):
    """{file: size in bytes} for every data file in the table (not .hoodie/)."""
    root = Path(path)
    return {str(p.relative_to(root)): p.stat().st_size for p in root.rglob("*") if p.is_file() and ".hoodie" not in p.parts and not p.name.endswith(".crc")}


def new_bytes(before, after):
    """Bytes written between two sizes() snapshots: the total size of files in `after` that weren't in `before`."""
    # TODO 2: sum the sizes in `after` whose file isn't a key of `before`
    raise NotImplementedError("TODO 2 in new_bytes()")


# Which table type fits each workload? "COPY_ON_WRITE" or "MERGE_ON_READ".
PICKS = {
    # A CDC feed from the orders database lands every 5 minutes; analysts query it a few times an hour.
    "cdc_every_5_minutes": None,  # TODO 3
    # The table is rebuilt once a night and read all day by hundreds of dashboards.
    "nightly_rebuild_for_dashboards": None,  # TODO 4
}


if __name__ == "__main__":
    spark = hudi_spark()
    for table_type in ["COPY_ON_WRITE", "MERGE_ON_READ"]:
        table = fresh(LAKE / "lab4" / table_type.lower())
        opts = {**hudi_options(table_type), "hoodie.datasource.write.operation": "upsert"}
        orders_df(spark).write.format("hudi").options(**opts).mode("append").save(str(table))
        written = 0
        # Three updates: on the fifth deltacommit Spark would compact the merge-on-read table inline (the default).
        for status in ["paid", "packed", "shipped"]:
            before = sizes(table)
            change = orders_df(spark, [("o-1002", "ravi", 240.0, status, "2026-12-01")])
            change.write.format("hudi").options(**opts).mode("append").save(str(table))
            written += new_bytes(before, sizes(table))
        print(f"{table_type:14} 3 one-row updates wrote {written:,} bytes")
    print("Picks:", PICKS)

"""Lab 2: climb the Iceberg tree.

Goal: create an Iceberg table with pyiceberg (no Spark), partitioned by day; delete a row; switch
to monthly partitions without rewriting anything; add a new order; and read the first snapshot.

Run it:   python lab2_iceberg_tree.py
Check it: python check.py 2
"""
from pyiceberg.expressions import EqualTo
from pyiceberg.partitioning import PartitionField, PartitionSpec
from pyiceberg.schema import Schema
from pyiceberg.transforms import DayTransform, MonthTransform
from pyiceberg.types import DateType, DoubleType, NestedField, StringType

from lakehouse import LAKE, fresh, iceberg_catalog, orders_arrow, tree

SCHEMA = Schema(
    NestedField(1, "order_id", StringType(), required=False),
    NestedField(2, "customer", StringType(), required=False),
    NestedField(3, "amount", DoubleType(), required=False),
    NestedField(4, "status", StringType(), required=False),
    NestedField(5, "order_date", DateType(), required=False),
)


def create_table(catalog, name):
    """Create the table, partitioned by day(order_date)."""
    spec = PartitionSpec(PartitionField(source_id=5, field_id=1000, transform=DayTransform(), name="order_date_day"))
    return catalog.create_table(name, schema=SCHEMA, partition_spec=spec)


def delete_order(table, order_id):
    """Delete one order by its id."""
    table.delete(EqualTo("order_id", order_id))


def switch_to_monthly(table):
    """Partition new data by month(order_date) from now on. Existing files must not be rewritten."""
    with table.update_spec() as update:
        update.remove_field("order_date_day")
        update.add_field("order_date", MonthTransform(), "order_date_month")


def read_snapshot(table, snapshot_id):
    """Read the table as it was at `snapshot_id`, as a pyarrow table."""
    return table.scan(snapshot_id=snapshot_id).to_arrow()


if __name__ == "__main__":
    folder = fresh(LAKE / "lab2")
    catalog = iceberg_catalog(folder)
    catalog.create_namespace("shop")
    t = create_table(catalog, "shop.orders")
    t.append(orders_arrow(t.schema()))
    first = t.current_snapshot().snapshot_id
    delete_order(t, "o-1005")
    switch_to_monthly(t)
    t.append(orders_arrow(t.schema(), [("o-1007", "ana", 120.0, "placed", "2026-12-03")]))
    tree(folder / "warehouse")
    print("Snapshots:", [s.snapshot_id for s in t.metadata.snapshots])
    print("Partition specs:", [str(s) for s in t.specs().values()])
    print("Now:           ", sorted(t.scan().to_arrow().column("order_id").to_pylist()))
    print("First snapshot:", sorted(read_snapshot(t, first).column("order_id").to_pylist()))

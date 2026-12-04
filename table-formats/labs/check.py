"""Check a Table Format X-Ray lab against the real table it writes, and print its unlock code.

    python check.py 0            # check lab0_first_table.py
    python check.py 3            # check lab3_hudi_mor.py
    python check.py 3 --solution # check the worked answer in solutions/ instead

Each check runs your functions on a fresh table under lake/check/, then reads the files on disk
itself to see that they did what the lab asks.
"""
import argparse
import importlib.util
import json
import re
import sys
import traceback
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from lakehouse import LAKE, ORDERS, fresh, iceberg_catalog, orders_arrow, orders_df  # noqa: E402

LABS = {
    0: ("lab0_first_table.py", "A folder vs a table", "TX0-FIRST-COMMIT"),
    1: ("lab1_delta_log.py", "Read the Delta log", "TX1-TIME-TRAVEL"),
    2: ("lab2_iceberg_tree.py", "Climb the Iceberg tree", "TX2-NEW-SPEC"),
    3: ("lab3_hudi_mor.py", "Hudi log files and compaction", "TX3-LOG-FILES"),
    4: ("lab4_cow_vs_mor.py", "Copy-on-write vs merge-on-read", "TX4-RIGHT-TYPE"),
}
CHECK = LAKE / "check"


class Failed(Exception):
    pass


def ok(text):
    print(f"  ✓ {text}")


def expect(cond, good, bad):
    if not cond:
        raise Failed(bad)
    ok(good)


def commit_lines(table, version):
    path = Path(table) / "_delta_log" / f"{version:020d}.json"
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def statuses(df):
    return {r.order_id: r.status for r in df.collect()}


def check0(lab):
    from lakehouse import delta_spark

    spark = delta_spark("check0")
    folder, table = fresh(CHECK / "lab0" / "parquet"), fresh(CHECK / "lab0" / "delta")
    lab.write_parquet_folder(orders_df(spark), folder)
    expect(folder.exists(), "write_parquet_folder() wrote a folder", "write_parquet_folder() didn't write anything")
    parts = sorted(p.name for p in folder.iterdir() if p.is_dir())
    expect(parts == ["order_date=2026-12-01", "order_date=2026-12-02"], "…with one order_date=… folder per day", f"The Parquet folder has {parts or 'no'} subfolders; partition it by order_date")
    expect(not (folder / "_delta_log").exists() and list(folder.rglob("*.parquet")), "…and only Parquet files: no log, so it's just files", "The Parquet folder should have Parquet files and no _delta_log/")

    lab.write_delta_table(orders_df(spark), table)
    log = table / "_delta_log"
    expect((log / "00000000000000000000.json").exists(), "write_delta_table() wrote _delta_log/00000000000000000000.json: version 0", "No _delta_log/00000000000000000000.json. Did you write with format('delta')?")
    lines = commit_lines(table, 0)
    adds = [a["add"] for a in lines if "add" in a]
    expect(sorted(a["partitionValues"].get("order_date") for a in adds) == ["2026-12-01", "2026-12-02"], "The commit adds one file per order_date partition", "The commit's add actions aren't partitioned by order_date")
    expect(all((table / a["path"]).exists() for a in adds), "Every file it adds is on disk", "An add action points at a file that isn't there")
    spark.stop()

    want = [next(iter(a)) for a in lines]
    got = lab.first_commit_actions(table)
    expect(list(got) == want, f"first_commit_actions() read the commit: {want}", f"first_commit_actions() returned {got}; the commit's lines are {want}")
    expect({"protocol", "metaData", "add", "commitInfo"} <= set(got), "protocol, metaData, add, and commitInfo: that's what makes a folder a table", "The first commit should have protocol, metaData, add, and commitInfo")


def check1(lab):
    from lakehouse import delta_spark

    spark = delta_spark("check1")
    table = fresh(CHECK / "lab1" / "orders")
    lab.create_table(orders_df(spark), table)
    proto = next(a["protocol"] for a in commit_lines(table, 0) if "protocol" in a)
    meta = next(a["metaData"] for a in commit_lines(table, 0) if "metaData" in a)
    expect(meta.get("configuration", {}).get("delta.enableDeletionVectors") == "true", "create_table() turned on deletion vectors", "delta.enableDeletionVectors isn't 'true' in the table's metaData. Add it as a write option.")
    expect("deletionVectors" in proto.get("writerFeatures", []), f"…so the protocol needs reader {proto['minReaderVersion']}, writer {proto['minWriterVersion']}, with the deletionVectors feature", "The protocol doesn't list the deletionVectors feature")
    expect(meta.get("partitionColumns") == ["order_date"], "…and partitioned by order_date", f"partitionColumns is {meta.get('partitionColumns')}; partition by order_date")

    lab.change_orders(spark, table)
    now = statuses(spark.read.format("delta").load(str(table)))
    expect(now.get("o-1002") == "delivered" and "o-1005" not in now and len(now) == 5, "change_orders() marked o-1002 delivered and deleted o-1005", f"After change_orders() the table has {sorted(now.items())}")
    versions = sorted(int(p.stem) for p in (table / "_delta_log").glob("*.json"))
    expect(versions == [0, 1, 2], "…in two commits: versions 1 and 2", f"The log has versions {versions}; do the update and the delete as two statements")
    dv_adds = [a["add"] for v in (1, 2) for a in commit_lines(table, v) if "add" in a and a["add"].get("deletionVector")]
    dvs = sorted(p.name for p in table.glob("deletion_vector_*.bin"))
    expect(dv_adds and dvs, f"Each change marked rows deleted with a deletion vector: {dvs[0]} …", "No add action carries a deletionVector. Are deletion vectors on?")
    expect(all(a["deletionVector"]["storageType"] == "u" and a["deletionVector"]["cardinality"] == 1 for a in dv_adds), "…each one a file next to the data (storageType 'u') that hides one row", "Unexpected deletion vector descriptors")

    want = {v: Counter(next(iter(a)) for a in commit_lines(table, v)) for v in versions}
    got = lab.actions_per_commit(table)
    got = {int(k): Counter(v) for k, v in got.items()}
    expect(got == want, "actions_per_commit() counted every commit's actions", f"actions_per_commit() returned {got}; the log says {want}")
    for v, c in want.items():
        print(f"      version {v}: {dict(c)}")

    old = statuses(lab.read_version(spark, table, 0))
    expect(old == {r[0]: r[3] for r in ORDERS}, "read_version(0) brought back all 6 orders as placed: time travel", f"read_version(0) returned {sorted(old.items())}")
    one = statuses(lab.read_version(spark, table, 1))
    expect(one.get("o-1002") == "delivered" and "o-1005" in one, "read_version(1) shows the update but not yet the delete", f"read_version(1) returned {sorted(one.items())}")
    spark.stop()


def check2(lab):
    from pyiceberg.transforms import DayTransform, MonthTransform

    folder = fresh(CHECK / "lab2")
    catalog = iceberg_catalog(folder)
    catalog.create_namespace("shop")
    t = lab.create_table(catalog, "shop.orders")
    spec = t.spec()
    expect(len(spec.fields) == 1 and isinstance(spec.fields[0].transform, DayTransform), "create_table() partitions by day(order_date)", f"The partition spec is {spec}; use DayTransform on order_date")
    t.append(orders_arrow(t.schema()))
    first = t.current_snapshot().snapshot_id
    day_files = sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*.parquet"))
    expect(any("order_date_day=2026-12-01" in f for f in day_files), "The first append wrote files under data/order_date_day=2026-12-01/ and …-02/", f"Unexpected data files: {day_files}")

    lab.delete_order(t, "o-1005")
    t.refresh()
    ids = sorted(t.scan().to_arrow().column("order_id").to_pylist())
    expect(ids == ["o-1001", "o-1002", "o-1003", "o-1004", "o-1006"], "delete_order() removed o-1005", f"After delete_order() the table has {ids}")
    expect(len(t.metadata.snapshots) == 2, "…in a new snapshot", f"There are {len(t.metadata.snapshots)} snapshots; expected 2")
    untouched = [f for f in day_files if "2026-12-01" in f]

    before = {p.relative_to(folder).as_posix() for p in folder.rglob("*.parquet")}
    lab.switch_to_monthly(t)
    t.refresh()
    after = {p.relative_to(folder).as_posix() for p in folder.rglob("*.parquet")}
    expect(isinstance(t.spec().fields[-1].transform, MonthTransform) and len(t.spec().fields) == 1, "switch_to_monthly() made month(order_date) the current spec", f"The current spec is {t.spec()}; remove the day field and add month(order_date)")
    expect(len(t.specs()) == 2, "…and the table now keeps both specs: spec 0 (day) and spec 1 (month)", f"The table has {len(t.specs())} specs")
    expect(after == before and len(t.metadata.snapshots) == 2, "…without writing a single data file or snapshot: partition evolution is metadata only", "Switching specs wrote data files or a snapshot; it should only change metadata")

    t.append(orders_arrow(t.schema(), [("o-1007", "ana", 120.0, "placed", "2026-12-03")]))
    new = sorted({p.relative_to(folder).as_posix() for p in folder.rglob("*.parquet")} - after)
    expect(len(new) == 1 and "order_date_month=2026-12/" in new[0], f"A new order went to {new[0].split('/data/')[-1] if new else '?'}: new data uses the new spec", f"The new order's file is {new}; expected one under order_date_month=2026-12/")
    expect(all((folder / f).exists() for f in untouched), "The old day-partitioned files are still there, still read with spec 0", "Old data files disappeared")

    got = sorted(lab.read_snapshot(t, first).column("order_id").to_pylist())
    expect(got == [r[0] for r in ORDERS], "read_snapshot(first) brought back all 6 orders, o-1005 included", f"read_snapshot(first) returned {got}")


def hudi_files(table):
    table = Path(table)
    return [p for p in table.rglob("*") if p.is_file() and ".hoodie" not in p.relative_to(table).parts and not p.name.endswith(".crc")]


def timeline(table):
    return sorted(p.name for p in (Path(table) / ".hoodie" / "timeline").iterdir() if p.is_file() and not p.name.startswith("."))


def check3(lab):
    from lakehouse import hudi_spark

    spark = hudi_spark("check3")
    table = fresh(CHECK / "lab3" / "orders")
    opts = lab.hudi_options()
    lab.write(orders_df(spark), table, "insert")
    props = (table / ".hoodie" / "hoodie.properties").read_text()
    expect("hoodie.table.type=MERGE_ON_READ" in props, "hudi_options() made a MERGE_ON_READ table (see .hoodie/hoodie.properties)", f"The table type isn't MERGE_ON_READ. Your options: {opts}")
    expect(re.search(r"^hoodie\.table\.recordkey\.fields=order_id$", props, re.M), "…keyed by order_id", "The record key isn't order_id")
    expect(sorted(p.name for p in table.iterdir() if p.is_dir() and not p.name.startswith(".")) == ["order_date=2026-12-01", "order_date=2026-12-02"], "…partitioned into order_date=… folders", "Partition folders should be order_date=2026-12-01 and order_date=2026-12-02 (turn on hive-style partitioning)")
    bases = [p for p in hudi_files(table) if p.suffix == ".parquet"]
    expect(len(bases) == 2, "The insert wrote one base file per partition: one file group each", f"Expected 2 base files, found {len(bases)}")

    lab.write(orders_df(spark, [("o-1002", "ravi", 240.0, "delivered", "2026-12-01")]), table, "upsert")
    logs = sorted(p.name for p in hudi_files(table) if ".log." in p.name)
    expect(len(logs) == 1 and logs[0].startswith("."), f"The upsert wrote one log file: {logs[0] if logs else '?'}", f"Expected one log file after the upsert, found {logs}")
    group = logs[0][1:].split("_")[0]
    expect(any(b.name.startswith(group + "_") for b in bases), "…in the same file group as the base file it changes (same fileId)", "The log file's fileId doesn't match a base file")
    expect(len([p for p in hudi_files(table) if p.suffix == ".parquet"]) == 2, "…and no base file was rewritten", "A base file was rewritten; with merge-on-read it shouldn't be")
    done = [n for n in timeline(table) if re.fullmatch(r"\d{17}_\d{17}\.\w+", n)]
    expect(done and done[-1].endswith(".deltacommit"), f"The timeline's newest completed instant is a deltacommit: {done[-1] if done else '?'}", f"Expected a completed .deltacommit, found {done}")

    got = lab.find_log_files(table)
    expect(list(got) == logs, "find_log_files() found exactly that log file", f"find_log_files() returned {got}; expected {logs}. Skip .hoodie/, whose metadata table has log files of its own.")

    snap = statuses(spark.read.format("hudi").load(str(table)))
    ro = statuses(lab.read_optimized(spark, table))
    expect(snap["o-1002"] == "delivered", "A snapshot query merges the log: o-1002 is delivered", f"The snapshot query says o-1002 is {snap['o-1002']}")
    expect(ro.get("o-1002") == "placed" and len(ro) == 6, "read_optimized() reads base files only: o-1002 still says placed", f"read_optimized() says o-1002 is {ro.get('o-1002')}; it should still be placed")

    extra = lab.compaction_options()
    lab.write(orders_df(spark, [("o-1003", "mei", 90.0, "delivered", "2026-12-01")]), table, "upsert", extra)
    names = timeline(table)
    expect(any(n.endswith(".compaction.requested") for n in names), "compaction_options() scheduled a compaction (.compaction.requested)", f"No compaction was scheduled. Your options: {extra}")
    expect(any(re.fullmatch(r"\d{17}_\d{17}\.commit", n) for n in names), "…and it completed as a commit", "The compaction didn't complete")
    ro = statuses(lab.read_optimized(spark, table))
    expect(ro["o-1002"] == "delivered" and ro["o-1003"] == "delivered", "After compaction the read-optimized view caught up: the logs are in new base files", f"After compaction read_optimized() still says {ro}")
    spark.stop()


def check4(lab):
    from lakehouse import hudi_spark

    picks = getattr(lab, "PICKS", {})
    for name in ("cdc_every_5_minutes", "nightly_rebuild_for_dashboards"):
        if picks.get(name) not in ("COPY_ON_WRITE", "MERGE_ON_READ"):
            raise NotImplementedError(f'TODO: set PICKS["{name}"] to "COPY_ON_WRITE" or "MERGE_ON_READ"')
    expect(lab.new_bytes({"a": 5, "b": 7}, {"a": 5, "b": 7, "c": 11, "d": 13}) == 24, "new_bytes() adds up only the new files", f"new_bytes({{'a': 5, 'b': 7}}, {{'a': 5, 'b': 7, 'c': 11, 'd': 13}}) returned {lab.new_bytes({'a': 5, 'b': 7}, {'a': 5, 'b': 7, 'c': 11, 'd': 13})}; expected 24")

    spark = hudi_spark("check4")
    results = {}
    for table_type in ("COPY_ON_WRITE", "MERGE_ON_READ"):
        table = fresh(CHECK / "lab4" / table_type.lower())
        opts = {**lab.hudi_options(table_type), "hoodie.datasource.write.operation": "upsert"}
        orders_df(spark).write.format("hudi").options(**opts).mode("append").save(str(table))
        props = (table / ".hoodie" / "hoodie.properties").read_text()
        expect(f"hoodie.table.type={table_type}" in props, f"hudi_options('{table_type}') made a {table_type} table", f"hudi_options('{table_type}') made a table of another type")
        written, mine = 0, 0
        for status in ("paid", "packed", "shipped"):
            before = lab.sizes(table)
            orders_df(spark, [("o-1002", "ravi", 240.0, status, "2026-12-01")]).write.format("hudi").options(**opts).mode("append").save(str(table))
            after = lab.sizes(table)
            mine += lab.new_bytes(before, after)
            written += sum(s for f, s in after.items() if f not in before)
        logs = [p for p in hudi_files(table) if ".log." in p.name]
        results[table_type] = (written, len(logs))
        expect(mine == written, f"{table_type}: 3 one-row updates wrote {written:,} bytes (your new_bytes() agrees)", f"{table_type}: your new_bytes() measured {mine:,} bytes; the files say {written:,}")
    spark.stop()
    cow, mor = results["COPY_ON_WRITE"], results["MERGE_ON_READ"]
    expect(cow[0] > 20 * mor[0], f"Copy-on-write wrote {cow[0] // max(mor[0], 1)}× more: every update rewrote a whole base file", "Copy-on-write should write far more than merge-on-read here")
    expect(mor[1] == 3 and cow[1] == 0, "Merge-on-read wrote 3 small log files instead; readers merge them until compaction", f"Expected 3 log files for merge-on-read and none for copy-on-write, found {mor[1]} and {cow[1]}")
    expect(picks["cdc_every_5_minutes"] == "MERGE_ON_READ", "A CDC feed every 5 minutes, read a few times an hour: merge-on-read", "For the 5-minute CDC feed, writes are the busy side. Which type makes writes cheap?")
    expect(picks["nightly_rebuild_for_dashboards"] == "COPY_ON_WRITE", "A nightly rebuild read by hundreds of dashboards: copy-on-write", "For the dashboards table, reads are the busy side. Which type makes reads cheap?")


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
    if args.lab != 2:
        print("  Starting Spark (about 10 seconds)…")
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
    except SystemExit:
        raise
    except Exception:
        traceback.print_exc()
        print(f"\n  ✗ Your code raised the error above. Read the last line, fix {file}, and try again.")
        sys.exit(1)
    print(f"\n  Lab {args.lab} passed. Your unlock code: {code}\n  Paste it on the Labs page.\n")


if __name__ == "__main__":
    main()

"""Shared helpers for the Table Format X-Ray labs. You don't need to edit this file."""
import datetime as dt
import os
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
LAKE = HERE / "lake"  # every lab writes here; delete it to start fresh

HUDI_BUNDLE = "org.apache.hudi:hudi-spark4.1-bundle_2.13:1.2.1"

COLUMNS = "order_id string, customer string, amount double, status string, order_date string"
ORDERS = [
    ("o-1001", "ana", 180.0, "placed", "2026-12-01"),
    ("o-1002", "ravi", 240.0, "placed", "2026-12-01"),
    ("o-1003", "mei", 90.0, "placed", "2026-12-01"),
    ("o-1004", "omar", 260.0, "placed", "2026-12-02"),
    ("o-1005", "lena", 150.0, "placed", "2026-12-02"),
    ("o-1006", "joao", 180.0, "placed", "2026-12-02"),
]


def require_java():
    """Fail early, with a friendly message, when Java 17+ isn't installed."""
    try:
        out = subprocess.run(["java", "-version"], capture_output=True, text=True, timeout=30).stderr
    except (FileNotFoundError, subprocess.TimeoutExpired):
        raise SystemExit("Spark needs Java 17 or newer, and 'java' isn't on your PATH.\nInstall it from https://adoptium.net/ and try again.")
    first = out.splitlines()[0] if out else ""
    try:
        major = int(first.split('"')[1].split(".")[0])
    except (IndexError, ValueError):
        return
    if major < 17:
        raise SystemExit(f"Spark 4 needs Java 17 or newer; you have: {first}\nInstall a newer one from https://adoptium.net/ and try again.")


def _builder(app):
    from pyspark.sql import SparkSession

    require_java()
    os.environ.setdefault("PYSPARK_PYTHON", sys.executable)
    return (
        SparkSession.builder.master("local[2]")
        .appName(app)
        .config("spark.ui.enabled", "false")
        .config("spark.ui.showConsoleProgress", "false")
        .config("spark.sql.shuffle.partitions", "2")
        .config("spark.sql.session.timeZone", "UTC")
    )


def delta_spark(app="table-xray"):
    """A local SparkSession that can read and write Delta tables."""
    from delta import configure_spark_with_delta_pip

    b = (
        _builder(app)
        .config("spark.sql.extensions", "io.delta.sql.DeltaSparkSessionExtension")
        .config("spark.sql.catalog.spark_catalog", "org.apache.spark.sql.delta.catalog.DeltaCatalog")
    )
    spark = configure_spark_with_delta_pip(b).getOrCreate()
    spark.sparkContext.setLogLevel("ERROR")
    return spark


def hudi_spark(app="table-xray"):
    """A local SparkSession that can read and write Hudi tables. (Delta and Hudi each need their own.)"""
    spark = (
        _builder(app)
        .config("spark.jars.packages", HUDI_BUNDLE)
        .config("spark.driver.extraJavaOptions", "-Djdk.attach.allowAttachSelf=true -Djol.skipHotspotSAAttach=true")  # quiets Hudi's memory-sizing warnings
        .config("spark.serializer", "org.apache.spark.serializer.KryoSerializer")
        .config("spark.kryo.registrator", "org.apache.spark.HoodieSparkKryoRegistrar")
        .config("spark.sql.extensions", "org.apache.spark.sql.hudi.HoodieSparkSessionExtension")
        .config("spark.sql.catalog.spark_catalog", "org.apache.spark.sql.hudi.catalog.HoodieCatalog")
        .getOrCreate()
    )
    spark.sparkContext.setLogLevel("ERROR")
    return spark


def iceberg_catalog(folder):
    """A pyiceberg catalog kept in a SQLite file, with its warehouse under `folder`. No Spark needed."""
    from pyiceberg.catalog.sql import SqlCatalog

    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    return SqlCatalog("lab", uri=f"sqlite:///{folder}/catalog.db", warehouse=(folder / "warehouse").as_uri())


def orders_df(spark, rows=ORDERS):
    """The six orders (or `rows`) as a DataFrame, in one file per partition."""
    return spark.createDataFrame(rows, COLUMNS).coalesce(1)


def orders_arrow(schema, rows=ORDERS):
    """The orders as a pyarrow table for pyiceberg, with order_date as a real date."""
    import pyarrow as pa

    return pa.Table.from_pylist(
        [dict(order_id=r[0], customer=r[1], amount=r[2], status=r[3], order_date=dt.date.fromisoformat(r[4])) for r in rows],
        schema=schema.as_arrow(),
    )


def fresh(path):
    """Delete a folder if it exists, so the lab starts from an empty table."""
    path = Path(path)
    shutil.rmtree(path, ignore_errors=True)
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def files(path):
    """Every file under `path` (relative paths), skipping Hadoop's .crc checksum side files."""
    path = Path(path)
    return sorted(str(p.relative_to(path)) for p in path.rglob("*") if p.is_file() and not (p.name.startswith(".") and p.name.endswith(".crc")))


def tree(path):
    """Print the files under `path` with their sizes, like the playground's file tree.

    Hudi's metadata table (.hoodie/metadata/) is a whole Hudi table of its own, so it's summed up in one line.
    """
    path = Path(path)
    print(f"{path.name}/")
    meta = [f for f in files(path) if f.startswith(".hoodie/metadata/")]
    for f in files(path):
        if f not in meta:
            print(f"  {f}  ({(path / f).stat().st_size:,} bytes)")
    if meta:
        print(f"  .hoodie/metadata/  (Hudi's metadata table: {len(meta)} files, not shown)")

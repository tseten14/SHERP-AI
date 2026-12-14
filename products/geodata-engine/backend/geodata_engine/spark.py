"""Lifecycle for the GeoData service's local PySpark runtime."""

import os
import sys
from threading import Lock, current_thread, main_thread


class SparkUnavailable(RuntimeError):
    """The service could not start Spark or complete an ETL job."""


_job_lock = Lock()
_context = None


def _get_context():
    from pyspark import SparkConf, SparkContext

    global _context
    if _context is None:
        if current_thread() is not main_thread():
            raise SparkUnavailable(
                "Start the Spark driver from the GeoData service main thread."
            )
        try:
            threads = int(os.getenv("SHERPAI_GEODATA_SPARK_THREADS", "2"))
        except ValueError as exc:
            raise SparkUnavailable(
                "Spark requires a local thread count between 1 and 8."
            ) from exc
        if not 1 <= threads <= 8:
            raise SparkUnavailable(
                "Spark requires a local thread count between 1 and 8."
            )
        os.environ.setdefault("SPARK_LOCAL_IP", "127.0.0.1")
        os.environ.setdefault("PYSPARK_PYTHON", sys.executable)
        conf = (
            SparkConf()
            .setAppName("SherpAI Data Ingestion Pipeline")
            .setMaster(f"local[{threads}]")
            .set("spark.driver.bindAddress", "127.0.0.1")
            .set("spark.driver.host", "127.0.0.1")
            .set("spark.driver.memory", "1g")
            .set("spark.ui.enabled", "false")
            .set("spark.ui.showConsoleProgress", "false")
        )
        _context = SparkContext.getOrCreate(conf=conf)
        _context.setLogLevel("ERROR")
    return _context


def run(operation):
    """Run one Spark action using the shared driver and bounded local parallelism."""
    try:
        from py4j.protocol import Py4JError
        from pyspark.errors import PySparkException
    except ImportError as exc:
        raise SparkUnavailable(
            "Install GeoData's PySpark runtime before starting ingestion."
        ) from exc

    with _job_lock:
        try:
            return operation(_get_context())
        except (OSError, Py4JError, PySparkException) as exc:
            raise SparkUnavailable(
                "Spark could not process the batch. Check the local Spark driver and JDK."
            ) from exc


def spark_version():
    return run(lambda context: context.version)


def stop():
    global _context
    with _job_lock:
        if _context is not None:
            try:
                _context.stop()
            finally:
                _context = None

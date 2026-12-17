import pytest

from geodata_engine import spark


@pytest.fixture(scope="session", autouse=True)
def spark_driver():
    """Start Spark on pytest's main thread before TestClient API workers."""
    spark.spark_version()
    yield
    spark.stop()

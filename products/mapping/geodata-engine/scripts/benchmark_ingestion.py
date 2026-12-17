"""Measure warm PySpark validation of bounded uploads without writing to PostGIS."""

from statistics import median
from time import perf_counter

from geodata_engine import spark
from geodata_engine.ingestion import IngestionRequest, process
from sample_ingestion import bridges, roads


def main():
    inventory = bridges()
    header = "id,feature_type,longitude,latitude\n"
    cases = {
        "Single point": dict(inventory, content=header + "000,a,42,41"),
        "Ann Arbor crossings": inventory,
        "Downtown roads": roads(),
        "Synthetic points": dict(
            inventory,
            content=header
            + "".join(f"{i:06},bridge,-83.745,42.245\n" for i in range(2000)),
        ),
    }
    print(f"Spark {spark.spark_version()}")
    try:
        start = perf_counter()
        process(IngestionRequest(**inventory))
        print(
            f"First bridge run after initialization: {(perf_counter() - start) * 1000:.0f} ms"
        )
        for name, values in cases.items():
            request = IngestionRequest(**values)
            samples = []
            for _ in range(6):
                batch = process(request)
                if (
                    batch.error_count
                    or len(batch.features) + batch.duplicate_count != batch.input_count
                ):
                    raise RuntimeError(f"Unexpected validation result for {name}")
                samples.append(batch.metrics["duration_ms"])
            print(
                f"{name} ({batch.input_count} rows): {median(samples[1:])} ms, warm samples {samples[1:]}"
            )
    finally:
        spark.stop()


if __name__ == "__main__":
    main()

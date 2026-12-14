#!/usr/bin/env python3
"""Prepare reviewed Ann Arbor layers or authorized market data with PySpark."""

import argparse
from contextlib import closing
from datetime import date
import json
from pathlib import Path
import re
import sqlite3
from tempfile import TemporaryDirectory, NamedTemporaryFile

from pyspark.sql import SparkSession, functions as F, types as T

FIELDS = {
    "address": "SITUS_ADR PackedPin LASTUPDATE",
    "buildings": "Bldg_Name ABG_BLD_HG PackedPin Updated",
    "parcels": "PIN Condo APARTMENT totalacres yearbuilt residentialArea commercialArea LANDUSE",
    "zoning": "ZONINGCLAS",
    "flood": "",
    "historic": "FullName",
    "landUse": "LANDUSE",
    "parks": "NAME",
    "cycling": "Site_Name",
}
TYPES = {
    "Point": 0,
    "LineString": 1,
    "MultiLineString": 2,
    "Polygon": 2,
    "MultiPolygon": 3,
}
ROW = T.StructType(
    [
        T.StructField("feed", T.StringType()),
        T.StructField("object_id", T.LongType()),
        T.StructField("attributes", T.StringType()),
        T.StructField("geometry", T.StringType()),
        T.StructField("shape", T.StringType()),
        T.StructField("lookup", T.StringType()),
        T.StructField("parcel_key", T.StringType()),
    ]
)
BOUNDS = T.StructType(
    [T.StructField(k, T.DoubleType()) for k in ("min_x", "min_y", "max_x", "max_y")]
)
SCHEMA = """
PRAGMA user_version=1;
CREATE TABLE sources(id TEXT PRIMARY KEY, retrieved TEXT NOT NULL, updated TEXT, license TEXT NOT NULL);
CREATE TABLE features(id INTEGER PRIMARY KEY, feed TEXT NOT NULL, object_id INTEGER NOT NULL,
  attributes TEXT NOT NULL, geometry TEXT NOT NULL, lookup TEXT NOT NULL, parcel_key TEXT,
  UNIQUE(feed, object_id));
CREATE INDEX by_parcel ON features(feed, parcel_key);
CREATE INDEX by_lookup ON features(feed, lookup);
CREATE VIRTUAL TABLE bounds USING rtree(id, min_x, max_x, min_y, max_y);
"""
PROPERTY_ID = r"^(a|b|p)-[1-9][0-9]{0,11}$"
LISTING = {
    "kind": "string",
    "status": "string",
    "price": "double",
    "bedrooms": "double",
    "bathrooms": "double",
    "area": "double",
    "taxes": "double",
    "hoa": "double",
    "listedAt": "string",
}
NUMERIC = {
    "price": (1, 1e10),
    "bedrooms": (0, 100),
    "bathrooms": (0, 100),
    "area": (1, 1e7),
    "taxes": (0, 1e8),
    "hoa": (0, 1e6),
}


def collection(path: Path):
    document = json.loads(path.read_text())
    if document.get("type") != "FeatureCollection" or not isinstance(
        document.get("features"), list
    ):
        raise ValueError(f"Expected a GeoJSON FeatureCollection in {path.name}")
    crs = document.get("crs")
    if crs and not re.search(
        r"(^|[:/])(4326|CRS84)$", str(crs.get("properties", {}).get("name", "")), re.I
    ):
        raise ValueError(
            f"Reproject {path.name} to WGS84 longitude/latitude before importing"
        )
    return document["features"]


def geometry_bounds(shape, geometry):
    try:
        depth = TYPES[shape]
        tree = json.loads(geometry)["coordinates"]
        positions = []

        def walk(node, level):
            if not isinstance(node, list) or not node:
                return False
            if level:
                return all(walk(child, level - 1) for child in node)
            if len(node) < 2 or any(
                not isinstance(v, (int, float)) or isinstance(v, bool) for v in node[:2]
            ):
                return False
            x, y = node[:2]
            if not (-84.05 <= x <= -83.45 and 42 <= y <= 42.56):
                return False
            positions.append((float(x), float(y)))
            return len(positions) <= 150000

        if not walk(tree, depth):
            return None
        polygons = (
            [tree] if shape == "Polygon" else tree if shape == "MultiPolygon" else []
        )
        if any(
            len(ring) < 4 or ring[0][:2] != ring[-1][:2]
            for polygon in polygons
            for ring in polygon
        ):
            return None
        if (
            shape == "LineString"
            and len(tree) < 2
            or shape == "MultiLineString"
            and any(len(line) < 2 for line in tree)
        ):
            return None
        x, y = zip(*positions)
        return min(x), min(y), max(x), max(y)
    except (KeyError, TypeError, ValueError):
        return None


def reviewed_date(value):
    return date.fromisoformat(value).isoformat()


def city_snapshot(spark, manifest_path, output):
    raw = json.loads(manifest_path.read_text())
    if not isinstance(raw, dict) or not raw or set(raw) - set(FIELDS):
        raise ValueError("Provide at least one supported feed in the city manifest")
    sources = []
    with TemporaryDirectory(prefix="sherpai-real-estate-") as folder:
        staging = Path(folder) / "features.ndjson"
        with staging.open("w") as writer:
            for feed, spec in raw.items():
                if (
                    spec.get("reviewed") is not True
                    or not str(spec.get("license", "")).strip()
                ):
                    raise ValueError(f"Review source and serving terms for {feed}")
                sources.append(
                    (
                        feed,
                        reviewed_date(spec["retrieved"]),
                        reviewed_date(spec["updated"]) if spec.get("updated") else None,
                        str(spec["license"])[:240],
                    )
                )
                for row in collection(manifest_path.parent / spec["file"]):
                    properties = row.get("properties") or {}
                    geom = row.get("geometry") or {}
                    identifier = properties.get("OBJECTID", row.get("id"))
                    if (
                        not isinstance(identifier, int)
                        or isinstance(identifier, bool)
                        or not 0 < identifier < 10**12
                    ):
                        raise ValueError(f"Invalid OBJECTID in {feed}")
                    fields = {
                        key: properties[key]
                        for key in FIELDS[feed].split()
                        if key in properties
                    }
                    fields["OBJECTID"] = identifier
                    lookup = str(
                        fields.get("SITUS_ADR") or fields.get("Bldg_Name") or ""
                    ).upper()
                    parcel_key = str(
                        fields.get("PackedPin") or fields.get("PIN") or ""
                    ).replace("-", "")
                    writer.write(
                        json.dumps(
                            {
                                "feed": feed,
                                "object_id": identifier,
                                "attributes": json.dumps(fields),
                                "geometry": json.dumps(geom),
                                "shape": geom.get("type"),
                                "lookup": lookup,
                                "parcel_key": parcel_key,
                            }
                        )
                        + "\n"
                    )
        bounds = F.udf(geometry_bounds, BOUNDS)
        dataframe = (
            spark.read.schema(ROW)
            .json(str(staging))
            .withColumn("bounds", bounds("shape", "geometry"))
            .cache()
        )
        invalid = dataframe.filter(F.col("bounds").isNull()).count()
        duplicates = (
            dataframe.groupBy("feed", "object_id")
            .count()
            .filter(F.col("count") > 1)
            .count()
        )
        if invalid or duplicates:
            raise ValueError(
                f"Refusing invalid snapshot. Invalid geometries={invalid}, duplicate IDs={duplicates}"
            )
        with NamedTemporaryFile(
            dir=output.parent, prefix=output.name, suffix=".tmp", delete=False
        ) as temporary:
            staging_db = Path(temporary.name)
        try:
            with closing(sqlite3.connect(staging_db)) as db, db:
                db.executescript(SCHEMA)
                db.executemany("INSERT INTO sources VALUES(?,?,?,?)", sources)
                written = 0
                feature_batch, bounds_batch = [], []
                for row in dataframe.toLocalIterator():
                    written += 1
                    feature_batch.append(
                        (
                            written,
                            row.feed,
                            row.object_id,
                            row.attributes,
                            row.geometry,
                            row.lookup,
                            row.parcel_key,
                        )
                    )
                    b = row.bounds
                    bounds_batch.append((written, b.min_x, b.max_x, b.min_y, b.max_y))
                    if len(feature_batch) >= 1000:
                        insert_city_rows(db, feature_batch, bounds_batch)
                insert_city_rows(db, feature_batch, bounds_batch)
            # Publish only after the feature rows and spatial index have both been committed.
            staging_db.replace(output)
            print(json.dumps({"feeds": len(sources), "features": written}))
        finally:
            staging_db.unlink(missing_ok=True)
            dataframe.unpersist()


def insert_city_rows(db, features, bounds):
    db.executemany("INSERT INTO features VALUES(?,?,?,?,?,?,?)", features)
    db.executemany("INSERT INTO bounds VALUES(?,?,?,?,?)", bounds)
    features.clear()
    bounds.clear()


def market(spark, input_path, media, transactions, provenance, output):
    info = json.loads(provenance.read_text())
    if (
        info.get("authorized") is not True
        or not str(info.get("url", "")).startswith("https://")
        or not str(info.get("license", "")).strip()
        or not str(info.get("name", "")).strip()
    ):
        raise ValueError(
            "Supply an authorized listing source with an HTTPS link and rights statement"
        )
    source = {key: info[key] for key in ("name", "url", "license")}
    source["retrievedAt"] = reviewed_date(info["retrievedAt"])
    source["updatedAt"] = (
        reviewed_date(info["updatedAt"]) if info.get("updatedAt") else None
    )
    if input_path.suffix.lower() == ".csv":
        df = spark.read.option("header", True).csv(str(input_path))
    else:
        rows = [row.get("properties") or {} for row in collection(input_path)]
        df = spark.createDataFrame(
            [
                {
                    k: str(row[k]) if row.get(k) is not None else None
                    for k in ("propertyId", *LISTING)
                }
                for row in rows
            ],
            schema=T.StructType(
                [T.StructField(k, T.StringType()) for k in ("propertyId", *LISTING)]
            ),
        )
    if not {"propertyId", "kind", "status"}.issubset(df.columns):
        raise ValueError("Required listing fields are propertyId, kind and status")
    df = df.select(
        *[
            F.col(key) if key in df.columns else F.lit(None).alias(key)
            for key in ("propertyId", *LISTING)
        ]
    )
    df = (
        df.withColumn("propertyId", F.trim("propertyId"))
        .withColumn("kind", F.lower(F.trim("kind")))
        .withColumn("status", F.lower(F.trim("status")))
    )
    invalid = ~F.coalesce(
        F.col("propertyId").rlike(PROPERTY_ID)
        & F.col("kind").isin("sale", "rent")
        & F.col("status").isin("active", "pending", "closed"),
        F.lit(False),
    )
    for name, (low, high) in NUMERIC.items():
        value = F.expr(f"try_cast(`{name}` as double)")
        invalid = invalid | (
            F.col(name).isNotNull()
            & (F.trim(name) != "")
            & ~F.coalesce(value.between(low, high), F.lit(False))
        )
    if (
        df.filter(invalid).limit(1).count()
        or df.groupBy("propertyId").count().filter(F.col("count") > 1).limit(1).count()
    ):
        raise ValueError(
            "Invalid listing identity, status, amount or duplicate property. No output published."
        )
    typed = df.select(
        "propertyId",
        "kind",
        "status",
        "listedAt",
        *[F.expr(f"try_cast(`{key}` as double)").alias(key) for key in NUMERIC],
    )
    published = []
    for row in typed.orderBy("propertyId").limit(10001).toLocalIterator():
        values = row.asDict()
        if values.get("listedAt"):
            values["listedAt"] = reviewed_date(values["listedAt"])
        published.append({**values, "authorized": True, "source": source})
    if len(published) > 10000:
        raise ValueError("Import exceeds the 10,000-record serving limit")
    assets = json.loads(media.read_text()) if media else []
    if not isinstance(assets, list):
        raise ValueError("Media manifest must contain an array")
    sales = normalize_sales(spark, transactions) if transactions else []
    with NamedTemporaryFile(
        "w", dir=output.parent, prefix=output.name, delete=False
    ) as temp:
        path = Path(temp.name)
        json.dump(
            {
                "schemaVersion": 1,
                "listings": published,
                "media": assets,
                "transactions": sales,
            },
            temp,
        )
    try:
        if path.stat().st_size > 10_000_000:
            raise ValueError("Import exceeds 10 MB")
        path.replace(output)
    finally:
        path.unlink(missing_ok=True)
    print(
        json.dumps(
            {
                "listings": len(published),
                "media": len(assets),
                "transactions": len(sales),
            }
        )
    )


def normalize_sales(spark, path):
    items = json.loads(path.read_text())
    if not isinstance(items, list) or len(items) > 40000:
        raise ValueError(
            "Provide up to 40,000 authorized historical transactions as a JSON array"
        )
    schema = T.StructType(
        [
            T.StructField(name, T.StringType())
            for name in ("id", "propertyId", "soldAt", "price", "source")
        ]
    )
    rows = []
    for item in items:
        if (
            not isinstance(item, dict)
            or item.get("authorized") is not True
            or item.get("kind") != "closed-sale"
        ):
            raise ValueError("Transactions require an authorized closed sale")
        provider = item.get("source") or {}
        if (
            not str(provider.get("url", "")).startswith("https://")
            or not str(provider.get("license", "")).strip()
            or not str(provider.get("name", "")).strip()
        ):
            raise ValueError(
                "Transactions require a named HTTPS source and rights statement"
            )
        sold_at, retrieved_at = (
            reviewed_date(item["soldAt"]),
            reviewed_date(provider["retrievedAt"]),
        )
        if sold_at > retrieved_at:
            raise ValueError("Transaction date is after the provider observation date")
        provider = {
            "name": provider["name"],
            "url": provider["url"],
            "license": provider["license"],
            "retrievedAt": retrieved_at,
            "updatedAt": reviewed_date(provider["updatedAt"])
            if provider.get("updatedAt")
            else None,
        }
        rows.append(
            (
                str(item.get("id") or ""),
                str(item.get("propertyId") or ""),
                sold_at,
                str(item.get("price") or ""),
                json.dumps(provider, sort_keys=True),
            )
        )
    frame = spark.createDataFrame(rows, schema).withColumn(
        "price", F.expr("try_cast(price as double)")
    )
    valid = (
        F.length("id").between(1, 160)
        & F.col("propertyId").rlike(PROPERTY_ID)
        & F.col("price").between(1, 1e10)
    )
    if (
        frame.filter(~F.coalesce(valid, F.lit(False))).limit(1).count()
        or frame.groupBy("id", F.get_json_object("source", "$.url"))
        .count()
        .filter(F.col("count") > 1)
        .limit(1)
        .count()
    ):
        raise ValueError("Invalid or duplicate historical sale records")
    return [
        {
            **row.asDict(),
            "source": json.loads(row.source),
            "kind": "closed-sale",
            "authorized": True,
        }
        for row in frame.orderBy("soldAt", "id").toLocalIterator()
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--master", default="local[2]")
    commands = parser.add_subparsers(dest="command", required=True)
    city = commands.add_parser("city")
    city.add_argument("manifest", type=Path)
    city.add_argument("output", type=Path)
    listings = commands.add_parser("listings")
    listings.add_argument("input", type=Path)
    listings.add_argument("provenance", type=Path)
    listings.add_argument("output", type=Path)
    listings.add_argument("--media", type=Path)
    listings.add_argument("--transactions", type=Path)
    args = parser.parse_args()
    spark = (
        SparkSession.builder.appName("SherpAI Real Estate")
        .master(args.master)
        .config("spark.ui.enabled", "false")
        .config("spark.sql.shuffle.partitions", "8")
        .getOrCreate()
    )
    spark.sparkContext.setLogLevel("WARN")
    try:
        if args.command == "city":
            city_snapshot(spark, args.manifest, args.output)
        else:
            market(
                spark,
                args.input,
                args.media,
                args.transactions,
                args.provenance,
                args.output,
            )
    finally:
        spark.stop()


if __name__ == "__main__":
    main()

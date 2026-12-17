# Data Ingestion Pipeline user guide

The Data Ingestion Pipeline turns location files into maps you can check, share and revisit. A survey team can save what it saw on a particular day. A map editor can publish a complete replacement after checking it. A reviewer can inspect both and decide whether a proposed change belongs on the map.

Sign in and open **Workspaces → Mapping → Data Ingestion Pipeline**. Readers can explore the shared catalog. A mapping operator can import, publish and restore. Ask your administrator for access if you only see the reader view. Use data approved for this shared workspace. Even a validation saves a copy on the server, and signed-in readers can see the report and its source information.

## Try the Ann Arbor bridge example

Select a point on the example map or choose a road in **Inspect a crossing**. The 2025 Federal Highway Administration inventory includes 82 bridges and nine culverts. You can explore these historical records without uploading anything.

1. Select **Download sample CSV** to inspect the raw file, or **Use bridge example** to load the same file directly. This practice copy contains 96 rows. SherpAI added extra spaces, mixed-case feature types and repeated IDs to a copy of the inventory.
2. Choose **Validate dataset**. PySpark repairs five rows and removes five duplicates. Three match exactly and two match after cleanup. Expand **Review corrections** for the row numbers. The preview shows the first 25 of 91 clean records.
3. Choose **Download clean CSV** or **Download clean GeoJSON** to get all 91 records. Import the ID column as text in spreadsheet apps to keep leading zeros. **Download quality report** saves the checks, counts and source metadata as JSON.
4. To add the cleaned inventory to the shared catalog, choose **Save observation**. To try another file without saving an observation, choose **Edit import** and **Use my own file**.

## Try a small map

1. Save the following two lines as `survey.csv` in a plain text editor. The point is made up for practice.
2. Under **Input**, select the file. Check the suggested format and dataset ID. The record estimate can be inaccurate for CSV fields containing line breaks.
3. Choose **Create new map** and give it an unused map ID such as `survey-demo`. A dataset ID groups related imports. A map ID identifies the map whose versions you want to keep together. Start each ID with a letter or digit. Use letters, numbers, periods, underscores or hyphens.
4. Enter **Synthetic practice survey** as the source. Leave unknown details blank. Use **Advanced options** for the source link, license, version, coordinate system or declared survey area.
5. Choose **Validate dataset**. Check the point, ID `001`, source and destination. Expect a warning about missing license or URL. No map changes yet.
6. Choose **Publish map version**. Under **Results**, open **Published maps and history**. Select the map and click the point or choose it in **Inspect feature**. Open **History** to find the import and its report.

```csv
id,feature_type,longitude,latitude
001,bridge,-83.74,42.28
```

## Use a real bundled sample

For a historical road map, ask your local administrator to prepare the file below in the [configured project environment](GEODATA_ENGINE.md#run-locally). This command creates a new file and prints the source information. It makes no publication request.

```sh
python products/mapping/geodata-engine/scripts/sample_ingestion.py roads | python -c 'import json,sys; r=json.load(sys.stdin); open("roads.geojson","x",encoding="utf8").write(r["content"]); print(r["provenance"])'
```

Repeat the import with `roads.geojson`, a new map ID and the printed source name, URL, license and source version. Credit **© OpenStreetMap contributors**, [ODbL 1.0](https://www.openstreetmap.org/copyright). The November 2026 Ann Arbor sample contains 154 road lines. Expect the first 25 in review. After publication inspect a road's name and source tags. The archive describes a past snapshot. It cannot tell you whether a road is open today.

For a survey example use `bridges` instead of `roads` in the command and change the output filename to `bridges.csv`. Choose **Observation** and copy the printed Federal Highway Administration National Bridge Inventory information. Leave CSV cleanup enabled. The same 96 practice rows as the [bridge example](#try-the-ann-arbor-bridge-example) produce 91 clean points. Leave capture time blank. The inventory year alone cannot establish it. See the [source notes](GEODATA_ENGINE.md#ingest-both-historical-samples).

## Prepare your own file

Use UTF-8 text, up to 2,000,000 bytes, 2,000 records and 100,000 coordinate pairs. Keep IDs as text, especially when using spreadsheets. Each feature needs a stable ID and a type such as `road` or `lane_boundary`.

- **CSV** stores one point per row. Use the headers in the example. Additional columns become text attributes. By default, the form trims leading and trailing whitespace and converts feature types to lowercase. Clear **Trim extra spaces and lowercase feature types** to preserve attribute spacing and require lowercase types in the file. For projected coordinates use `x,y` and supply the coordinate system.
- **GeoJSON** needs a FeatureCollection. Each Feature needs an ID, a shape and a properties object with `feature_type`. Points, lines, polygons and their multipart forms are supported. Close every polygon ring by repeating the starting point.
- **CRS** describes how coordinates locate a place. Use longitude first, then latitude in degrees for OGC:CRS84 or EPSG:4326. EPSG:3857 uses Web Mercator meters. Check the preview against a known location. Two plausible numbers in the wrong order may pass validation.

## Read a report and choose what to save

Validation checks record format, coordinates, shapes, IDs and declared coverage. **Errors** block the whole batch. **Warnings** need attention before saving. Expand **Preview rows** for source row numbers and attributes. Counts cover the entire parsed batch. The list shows at most 100 findings. Fix the source, choose **Edit import** and validate again.

Downloads include the entire validated dataset in longitude and latitude. If a text field could be interpreted as a spreadsheet formula, use the GeoJSON download.

Identical repeated IDs keep the first valid copy. Different features sharing an ID cause an error. Optional polygon repair can alter shape. Compare affected shapes to your originals before using it. Keep the original file.

**Update existing map** replaces all features, including those missing from the new file. Search by map ID. Review the current version before confirming. If someone else publishes first, refresh, inspect their version and validate again. If confirmation times out, retry the same confirmation or check History for its saved version or observation.

**Save observation** records evidence separately. Enter capture time with a time zone when known. Declared coverage means the area actually surveyed, in west, south, east, north order. The outline around detected features alone does not establish coverage. Enter measured alignment error in meters and only list fully surveyed types when supported by evidence. An empty survey needs these details and declared coverage. Missing items alone never prove removal.

## Explore, compare and restore

Use **Use visible area** after zooming, or enter four bounds and apply them. **Clear** removes the filter. Use the page controls when only some matches are shown. The inspector describes the selected version. Click **Inspect run** when available for the original checks.

Select the newer **Version** and choose an older **Compare with** version. Added and removed refer to IDs present on just one side. A change in shape, type, attributes or line direction counts as modified. Starting a polygon at another corner does not. The totals include unchanged IDs. The colored highlights cover the current change page across both versions, even with a spatial filter.

To recover earlier contents, select the historical version, choose **Restore selected as new version** and check the target and current IDs in the confirmation. Cancel if either is unexpected. Restore keeps both versions and creates a third. Use **Map version history** for publication and restoration records, and **History** for validation reports, observations and import outcomes.

## Use other workspaces

[MapDiff](MAPDIFF_AI.md) compares a specific map version with a separate observation. Choose the matching pair there. It supports crosswalk polygons and lane boundary lines. Review evidence before accepting a proposal. Acceptance can make other proposals stale.

**Open in Driving Simulation** sends the selected version, including a historical one. The overlay is a visual reference. It does not build a new road network or verify safe driving conditions. Validation cannot guarantee real-world accuracy, survey completeness, ownership rights or suitability for navigation.

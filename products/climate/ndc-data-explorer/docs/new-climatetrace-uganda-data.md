# New Climate TRACE Uganda export

`data/exports/new-climatetrace_uganda_data.csv` contains the complete **published
Uganda national aggregate for 2024, CO₂e using the 100-year warming period**.
It covers every sector and subsector returned by the live API definitions.
This is Climate TRACE inventory data, not the older demonstration series.

For 2015–2025, all five gases and source-level detail that still adds up to
the national totals, use `data/exports/uganda-complete-inventory/` instead; see
[docs/qlik/uganda-complete-inventory.md](qlik/uganda-complete-inventory.md).

## What a row means

Each row is one **national subsector in one calendar month**. The current
snapshot contains 816 rows: 68 subsectors × 12 months, across 10 sectors.
The CSV deliberately does not mix annual totals, sector subtotals or individual
sources into those rows. Summing `emissions_mtco2e` produces annual national
totals without double-counting. Filter `sector=agriculture` and `year=2024` to
obtain approximately **34.064 MtCO₂e**, displayed as **34.1 Mt**.

All API-reported zeros and negative quantities are retained. Missing or null
quantities cause extraction to fail; they are never changed to zero. Original
Climate TRACE sector and subsector slugs are retained rather than silently
mapping them to NDC/IPCC sectors.

## Using it in Qlik

1. Load this CSV as the replacement **national Climate TRACE fact table**.
   Do not append it to the previous Climate TRACE fact rows.
2. Use `year`, `sector` and optionally `subsector` as selections. Use
   `Sum(emissions_mtco2e)` as the emissions measure. For 2024, all 12 monthly
   records per subsector must remain in scope to show the annual value.
3. Keep `gas=co2e_100yr`. All observations have this gas; do not add them to
   observations for other gases or warming periods.
4. For the website's default **all-sectors total excluding land use**, exclude
   `sector=forestry-and-land-use`. Include it for the **net total including
   land use**. There are no precomputed national totals repeated on CSV rows.
5. `emission_type` describes the sign of the monthly aggregate: `Emission`,
   `Removal (net negative)`, or `Zero`. A negative net land balance is not
   necessarily a gross removal measurement. Filtering to positive rows changes
   the accounting scope and must not be described as the full net inventory.
6. Check that Qlik treats `year`, `month`, `emissions_tco2e` and
   `emissions_mtco2e` as numeric. Decimal separator is `.`; units are tonnes
   and million tonnes, respectively.
7. Do not join government or target rows to these observations in a way that
   repeats them. Actual application reload and expressions must be checked in
   Qlik; generating this export does not update the connected application.

The primary CSV has national observations, so no facility identifiers,
coordinates or district allocation are invented for national-only quantities.

## Source records and evidence

`data/exports/new-climatetrace_uganda_data_support/` contains:

- `available_sources_2024.csv`: every available annual source-list record,
  including coordinates, activity, factors and capacity where the API provides
  them. All source pages are fetched through a final empty/null response, and
  all source IDs and fields are independently checked against separate queries
  for every sector. Duplicate IDs or unexpected country/year/gas values fail
  extraction.
- `validation.json`: annual sector controls, completeness checks, CSV SHA-256,
  extraction times and each subsector's national aggregate minus available
  source-list sum. This difference is a **coverage/reconciliation diagnostic**,
  not a fabricated facility or a removal observation.
- `requests.json` and `raw/`: exact request URLs, retrieval times, SHA-256 hashes
  and the unmodified JSON responses, including sector-filtered controls and
  API definitions. Unflattened source fields remain available in the raw JSON.

**Never add source-list emissions to the primary CSV's national quantities.**
They are two views of overlapping emissions. Source-list totals do not cover
all national emissions, which is why the primary national file uses aggregates.
Source-level detail that Climate TRACE does not publish through this endpoint
cannot be recovered or claimed complete at facility/district level.

## Refresh and checks

Run from the repository root:

```sh
python3 scripts/export_climatetrace_uganda.py
python3 -m unittest discover -s scripts -p test_export_climatetrace_uganda.py -v
```

The extractor preserves existing snapshots: it refuses to overwrite an existing
output CSV or support directory. For a later snapshot, choose a different
`--output data/exports/<snapshot-name>.csv`. `--year` defaults to 2024; changing
it requests that real inventory year rather than generating an annual series.

The extractor verifies definitions, all monthly keys, annual and monthly
hierarchies, separate queries for every sector, the `all_no_forest` national
control, source pagination, signs, unit conversion and saved-CSV readback. The
regression suite injects missing months, omitted zero subsectors, duplicate
records, incorrect scopes, invalid numbers, offsetting accounting errors and
corrupted saved values to ensure these problems are rejected.

The API repeated some zero-valued sources across small offset pages during
verification. The exporter requests larger batches (10,000 records), checks
for duplicates, and verifies the complete result independently by sector. It
also checks the API's terminal `null` response without treating null emissions
quantities as zero. It fails rather than silently deduplicating uncertain pages.

Completeness here means **all observations published by the queried API
endpoints for Uganda, 2024 and co2e_100yr**. It does not imply complete physical
measurement of every emitter, or methodological equivalence to Uganda's NDC.
The API version is `v7`; that is not an inventory release label. Historical
estimates may be revised, so this export retains raw responses and retrieval
times rather than claiming an undocumented data-release identifier.

Sources: [Climate TRACE API reference](https://api.climatetrace.org/v7/docs/index.html),
[Uganda 2024 national aggregate](https://api.climatetrace.org/v7/sources/emissions?year=2024&gas=co2e_100yr&gadmId=UGA).

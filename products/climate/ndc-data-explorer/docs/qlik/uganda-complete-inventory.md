# Uganda complete inventory for Qlik

`data/exports/uganda-complete-inventory/` is the Climate TRACE inventory for
Uganda, 2015–2025, in which every subsector, year and gas adds up to the
published national aggregate. Source-level detail is kept wherever Climate
TRACE publishes it; the remainder is one **national residual** row per
subsector, year and gas.

This package is for review. Nothing here changes the live application until
Joaquim signs off the spec changes listed at the end.

## Why the Qlik totals were too low

Qlik loaded only source-level records. For 2024 (CO₂e, 100-year GWP, excluding
land use), Climate TRACE publishes 63.54 Mt nationally, but the individual
sources add up to only 35.39 Mt. Agricultural soils, enteric fermentation,
manure, domestic wastewater and most residential combustion are estimated
nationally and have few or no individual sources. Reading sources alone
therefore drops about 28 Mt.

There was also a second problem (step 1). In
`data/exports/climate-trace-uganda-sources-2021-2025.csv`, the 2022–2025 rows
are labelled v7 but were derived from 2021: its 2024 source sum is 36.09 Mt,
compared with 35.39 Mt in the real 2024 source list, and 462 of 3,864 sources
have identical 2021 and 2024 values. **Do not load that file or append it to
this package.**

| Year | National, excl. land use (Mt) | Sources (Mt) | National residual (Mt) |
|---|---|---|---|
| 2021 | 58.65 | 32.15 | 26.50 |
| 2022 | 58.75 | 32.28 | 26.47 |
| 2023 | 61.45 | 33.93 | 27.52 |
| 2024 | 63.54 | 35.39 | 28.15 |
| 2025 | 64.04 | 36.61 | 27.43 |

Climate TRACE publishes no source lists before 2021, so 2015–2020 consist
entirely of national residual rows.

## Files

| File | Contents |
|---|---|
| `Fact_Emissions.csv` | Grain: asset × year × gas. Facility rows plus national residual rows. This is the only table to sum. |
| `Ref_National.csv` | National aggregate per subsector, year and gas. Used for checks only; never add it to the fact table. |
| `reconciliation_2015-2025.csv` | Per subsector, year and gas: national total, source sum, missing share, pattern, residual and pass/fail. |
| `validation.json` | Acceptance results, scope, release stamp, row counts and SHA-256 hashes of the CSVs. |
| `requests.json`, `raw/` | Every API request with its timestamp and hash, plus the gzipped raw responses. |
| `UGA_complete_inventory.qvs` | Load script, copied from `scripts/qlik/UGA_complete_inventory.qvs`. |

Every row carries `data_version` (`climate-trace-api-v7; data-release-5.12.0`),
`release_date` (2026-10-29) and `download_date`. Quantities are in tonnes of
the gas in `gas`; the gases are `co2e_100yr` (headline), `co2e_20yr`, `co2`,
`ch4` and `n2o`. **Always filter to a single gas**; never sum across gases.

Residual rows have `asset_id = UGA-<subsector>-RESIDUAL`,
`asset_name = Uganda – not attributed to individual sources`,
`source_type = National residual`, `admin_level = country`, no coordinates and
no district. `allocation_method` explains why the row exists:

- `national_residual_not_allocated`: national total minus source sum, in any
  sector, whenever the gap is more than 0.01 t. Closing every gap is what
  makes Qlik show the same figures as climatetrace.org.
- `national_only_no_source_list`: no source list was published for that year
  (2015–2020), so the whole subsector is a national row. Land-use removals in
  those years are negative.

Facility rows have `source_type = Facility` and a district assigned by their
coordinates.

## Loading in Qlik

1. Copy the package folder to the Qlik data connection and set `vDataPath` in
   the Settings tab.
2. Load with `UGA_complete_inventory.qvs`. It loads `Fact_Emissions` and
   `Ref_National`, joined on `%GroupKey` (subsector|year|gas) to avoid
   synthetic keys.
3. The script rebuilds the reconciliation in Qlik and **stops the reload** if
   any subsector, year and gas is more than 0.01 t away from the national
   total. A failed reload means something was appended or filtered; do not
   publish it.

`Fact_Emissions.csv` can also be sent on its own as a single file. It holds
every row needed for the totals; only the in-Qlik check above needs
`Ref_National.csv`.

## Dashboard rules

- **Headline:** total excluding forestry and land use, `$(eHeadlineMt)`,
  CO₂e with the 100-year GWP. For 2024 this is 63.5 Mt.
- **Land use on its own panel** (`$(eLandUseMt)`). It swings from +17.4 Mt to
  −165.0 Mt between 2019 and 2024 (2024 is −55.2 Mt), so it would dominate a
  combined total.
- **NDC target:** the 2030 target (112.1 Mt) stays on a separate panel. It is
  not a Climate TRACE observation and must not be joined to these rows.
- **Residuals:** style `source_type = National residual` distinctly (for
  example hatched or grey) and show `$(eResidualShare)` near the headline.
  Residuals have no district, so district maps show only facility rows and
  must say so.
- **Toggle:** bind a variable input to `vInventoryView` with the values
  `Complete inventory` and `Facilities only`. The headline and land-use
  expressions follow it through `vViewFilter`.
- **Footer:** show `$(vFooter)` on every sheet. It gives the data version,
  release date, download date and GWP note: Climate TRACE uses AR6 values;
  Uganda's national inventory (SBUR 2025) uses AR5. Do not compare the two
  without stating this.

## Refreshing

Each Climate TRACE release can revise past years, so refresh with a full reload,
never by appending a year. Update `TRACE_RELEASE` in `config/climateTrace.js`
from [climatetrace.org/data](https://climatetrace.org/data), then build into a
new folder:

```sh
cd scripts
python3 build_uganda_complete_inventory.py --output ../data/exports/uganda-complete-inventory-<release>
python3 -m unittest discover -s . -p "test_build_uganda_complete_inventory.py" -v
```

The build refuses to overwrite an existing folder and publishes nothing if any
acceptance check fails. `--years` and `--gases` narrow the scope for testing.

## Acceptance results (release 5.12.0, downloaded 2026-11-02)

All checks in `validation.json` passed:

- Every subsector, year and gas, 2015–2025, matches the national total within
  0.01 t.
- Every sector total, for every year and gas, shows the same value as the
  national aggregate when rounded to 0.1 Mt, as Qlik displays it.
- 2024 total excluding land use: 63.536 Mt (target 63.5 ± 0.3).
- 2024 agriculture: 34.064 Mt (target 34.1 ± 0.2), the 34.1 Mt shown on
  climatetrace.org.
- Version fields are filled on every row; no row has a year label different
  from the year it was requested for.
- Each asset, year and gas appears once.

As a separate check, the file was summed the way the Qlik charts do and
compared with the live API behind climatetrace.org: 660 values (every sector
plus both totals, 2015–2025, all five gases) all match at one decimal, and the
largest difference is under 0.01 t.

## Spec changes for Joaquim's sign-off

1. **v7 rather than v6.** The live API is v7. The release is data release
   5.12.0 (published 29 October 2026, data through August 2026); the API does
   not report it, so it is recorded in `config/climateTrace.js`.
2. **Every gap is closed.** The spec validates within 0.5%, which still
   left the dashboard 0.1 Mt off climatetrace.org in seven places (for
   example 2024 agriculture showed 34.0 rather than 34.1). A residual is
   therefore created for every gap over 0.01 t. For 2024 (co2e_100yr) this
   gives 27 residual subsectors rather than the 12 listed in the spec.
3. **Land use gets residuals too.** The spec excludes land use from residuals,
   but without them land-use totals differ from climatetrace.org (2023 showed
   −6.4 Mt rather than −6.3). Land-use gaps in 2021–2025 are small; the largest
   is about 0.03 Mt.
4. **2015–2020 are national-only.** No source lists exist for those years, so
   every subsector is one national row.
5. **Qlik app changes are not included.** Lkp_Allocation and changes inside
   the Qlik app are outside this package. The QVS has not yet been run in Qlik.

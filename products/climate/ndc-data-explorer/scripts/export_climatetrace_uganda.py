#!/usr/bin/env python3
"""Export complete published Uganda national aggregates and available source detail.

The primary CSV contains ONLY monthly national subsector observations. Source
detail and reconciliation controls live in a separate support directory so a
Qlik Sum(emissions_mtco2e) cannot count aggregates and sources twice.
"""
import argparse
import csv
import hashlib
import json
import subprocess
import tempfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parents[1]
BASE = 'https://api.climatetrace.org/v7'
GAS = 'co2e_100yr'
COUNTRY = 'UGA'
MILLION = Decimal(1_000_000)
# Upstream floating point aggregation differs by micro-tonnes. Do not round CSVs.
TOLERANCE = Decimal('0.01')  # tonnes, not Mt
FIELDS = [
    'country', 'country_name', 'gadm_id', 'year', 'month', 'period', 'gas',
    'sector', 'subsector', 'emissions_tco2e', 'emissions_mtco2e',
    'emission_type', 'is_land_use', 'quantity_status', 'record_type',
    'api_version', 'api_endpoint', 'extracted_at_utc',
]
SOURCE_FIELDS = [
    'country', 'year', 'gas', 'source_id', 'source_name', 'sector', 'subsector',
    'source_type', 'asset_type', 'latitude', 'longitude', 'coordinate_srid',
    'emissions_tco2e', 'emissions_mtco2e', 'emissions_factor',
    'emissions_factor_units', 'activity', 'activity_units', 'capacity',
    'capacity_units', 'capacity_factor', 'api_version', 'api_endpoint',
    'extracted_at_utc',
]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def number(value):
    require(not isinstance(value, bool) and value is not None,
            'Missing or invalid numeric quantity; it must not become zero')
    result = Decimal(str(value))
    require(result.is_finite(), 'Non-finite API quantity')
    return result


def close(actual, expected, label):
    require(abs(actual - expected) <= TOLERANCE,
            f'{label}: {actual} != {expected} tonnes')


def index_rows(rows, dimensions, year=None, gas=GAS):
    require(isinstance(rows, list) and rows, 'Missing aggregate observations')
    indexed = {}
    for row in rows:
        require(row.get('gas') == gas, 'Unexpected gas')
        if year is not None:
            require(row.get('year') == year, 'Unexpected inventory year')
            require(type(row.get('month')) is int and 1 <= row['month'] <= 12,
                    'Invalid calendar month')
        key = tuple(row[d] for d in dimensions)
        require(key not in indexed, f'Duplicate observation: {key}')
        indexed[key] = number(row.get('emissionsQuantity'))
    return indexed


def validate_aggregate(payload, year, expected_sectors=None,
                       expected_subsectors=None, gas=GAS):
    location = payload.get('location', {})
    require(location.get('gadmId') == COUNTRY and
            location.get('country') == COUNTRY, 'Unexpected geography')
    annual = index_rows(payload['totals']['summaries'], (), gas=gas)
    monthly = index_rows(payload['totals']['timeseries'], ('month',), year, gas)
    sectors = index_rows(payload['sectors']['summaries'], ('sector',), gas=gas)
    sector_months = index_rows(payload['sectors']['timeseries'],
                               ('sector', 'month'), year, gas)
    subsectors = index_rows(payload['subsectors']['summaries'],
                            ('sector', 'subsector'), gas=gas)
    observations = index_rows(payload['subsectors']['timeseries'],
                               ('sector', 'subsector', 'month'), year, gas)
    months = set(range(1, 13))
    require(set(monthly) == {(m,) for m in months}, 'Missing national month')
    require({s for s, _ in subsectors} == {s for s, in sectors},
            'Sector/subsector coverage mismatch')
    if expected_sectors is not None:
        require({s for s, in sectors} == set(expected_sectors),
                'National response omits or adds API sector definitions')
    if expected_subsectors is not None:
        names = [sub for _, sub in subsectors]
        require(len(names) == len(set(names)), 'Subsector mapped to two sectors')
        require(set(names) == set(expected_subsectors),
                'National response omits or adds API subsector definitions')
    require(set(sector_months) == {(s, m) for s, in sectors for m in months},
            'Missing or extra sector/month observations')
    require(set(observations) == {(s, sub, m) for s, sub in subsectors
                                  for m in months},
            'Missing or extra subsector/month observations')
    close(sum(monthly.values()), annual[()], '12 months / national annual')
    close(sum(sectors.values()), annual[()], 'Sectors / national annual')
    close(sum(subsectors.values()), annual[()], 'Subsectors / national annual')
    for (sector,), value in sectors.items():
        close(sum(v for (s, _), v in sector_months.items() if s == sector),
              value, f'{sector}: months / annual')
        close(sum(v for (s, _), v in subsectors.items() if s == sector),
              value, f'{sector}: subsectors / annual')
    for key, value in subsectors.items():
        close(sum(v for (s, sub, _), v in observations.items()
                  if (s, sub) == key), value, f'{key}: months / annual')
    for month in months:
        close(sum(v for (s, m), v in sector_months.items() if m == month),
              monthly[(month,)], f'Month {month}: sectors / total')
        for sector, in sectors:
            close(sum(v for (s, sub, m), v in observations.items()
                      if s == sector and m == month),
                  sector_months[(sector, month)],
                  f'Month {month}: {sector} subsectors / sector')
    return {'annual': annual[()], 'monthly': monthly, 'sectors': sectors,
            'subsectors': subsectors, 'observations': observations}


def make_rows(validated, year, endpoint, timestamp, gas=GAS):
    rows = []
    for (sector, subsector, month), quantity in sorted(
            validated['observations'].items()):
        rows.append(dict(zip(FIELDS, [
            COUNTRY, 'Uganda', COUNTRY, year, month, f'{year}-{month:02d}', gas,
            sector, subsector, quantity, quantity / MILLION,
            'Removal (net negative)' if quantity < 0 else
            'Emission' if quantity > 0 else 'Zero',
            int(sector == 'forestry-and-land-use'),
            'reported_zero' if quantity == 0 else 'reported_value',
            'national_subsector_month', 'v7', endpoint, timestamp,
        ])))
    return rows


def add_source_page(sources, seen, page, year, gas=GAS):
    require(isinstance(page, list), 'Source response is not an array')
    for row in page:
        require(row.get('country') == COUNTRY and row.get('year') == year
                and row.get('gas') == gas, 'Unexpected source scope')
        require(row.get('id') is not None, 'Missing source identifier')
        key = (str(row['id']), year, gas)
        require(key not in seen, f'Duplicate source across pages: {key}')
        number(row.get('emissionsQuantity'))
        seen.add(key)
        sources.append(row)


def source_pages(client, params, page_size=10000):
    """Use large batches to avoid unstable zero-quantity ties at small offsets.

    A separate sector-by-sector extraction also verifies the unfiltered ID set.
    This API returns JSON null (rather than []) beyond its last source.
    """
    sources, seen, offset, page_count = [], set(), 0, 0
    while True:
        page, _ = client.get('/sources', dict(params, limit=page_size, offset=offset))
        page_count += 1
        if page is None or page == []:
            break
        require(isinstance(page, list), 'Invalid source page')
        require(len(page) <= page_size, 'Source page exceeds requested limit')
        if 'sectors' in params:
            require(all(r.get('sector') == params['sectors'] for r in page),
                    'Source sector filter was ignored')
        add_source_page(sources, seen, page, params['year'], params.get('gas', GAS))
        offset += len(page)
        require(page_count < 1000, 'Source pagination did not terminate')
    return sources, page_count


def write_csv(path, fields, rows):
    with path.open('w', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=fields, lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)
    # Verify every field and value after serialization, not just row count.
    with path.open(newline='', encoding='utf-8') as stream:
        reader = csv.DictReader(stream)
        require(reader.fieldnames == fields, 'Saved CSV header changed')
        saved = list(reader)
    expected = [{k: '' if r[k] is None else str(r[k]) for k in fields}
                for r in rows]
    require(saved == expected, 'Saved CSV differs from verified observations')
    return saved


def verify_saved(rows, validated, year):
    require(all(r['country'] == COUNTRY and r['gas'] == GAS and
                r['year'] == str(year) for r in rows), 'Saved CSV scope changed')
    keys = [(r['sector'], r['subsector'], int(r['month'])) for r in rows]
    require(len(set(keys)) == len(keys), 'Saved CSV contains duplicate records')
    require(set(keys) == set(validated['observations']), 'Saved CSV lost records')
    for row, key in zip(rows, keys):
        require(number(row['emissions_tco2e']) == validated['observations'][key],
                'Saved quantity or sign changed')
        require(number(row['emissions_mtco2e']) * MILLION ==
                number(row['emissions_tco2e']), 'Tonnes / Mt conversion failed')
    close(sum(number(r['emissions_tco2e']) for r in rows),
          validated['annual'], 'Saved CSV / national annual')


class Client:
    def __init__(self, directory):
        self.directory = directory
        self.requests = []

    def get(self, path, params=None):
        url = BASE + path + ('?' + urlencode(params) if params else '')
        # curl uses the platform CA store; certificate verification stays enabled.
        result = subprocess.run([
            'curl', '-sS', '--fail-with-body', '--retry', '3', '--retry-delay', '1',
            '--retry-max-time', '90', '--connect-timeout', '15', '--max-time', '45',
            url,
        ], check=True, capture_output=True)
        body = result.stdout
        payload = json.loads(body, parse_float=Decimal)
        filename = f'{len(self.requests) + 1:03d}.json'
        (self.directory / filename).write_bytes(body)
        self.requests.append({
            'url': url, 'raw_file': f'raw/{filename}',
            'retrieved_at_utc': datetime.now(timezone.utc).isoformat(),
            'sha256': hashlib.sha256(body).hexdigest(), 'bytes': len(body),
        })
        return payload, url


def json_write(path, value):
    path.write_text(json.dumps(value, indent=2, default=str) + '\n')


def export(year, output):
    output = output.resolve()
    support = output.parent / (output.stem + '_support')
    require(not output.exists() and not support.exists(),
            'Output already exists; choose a new --output path to retain snapshots')
    output.parent.mkdir(parents=True, exist_ok=True)
    started = datetime.now(timezone.utc).isoformat()
    with tempfile.TemporaryDirectory(prefix='.uganda-api-', dir=output.parent) as td:
        stage = Path(td)
        support_stage = stage / 'support'
        raw = support_stage / 'raw'
        raw.mkdir(parents=True)
        client = Client(raw)
        definitions, _ = client.get('/definitions/sectors')
        subdefinitions, _ = client.get('/definitions/subsectors')
        require(isinstance(definitions, list) and len(definitions) == len(set(definitions)),
                'Invalid sector definitions')
        require(isinstance(subdefinitions, list) and
                len(subdefinitions) == len(set(subdefinitions)),
                'Invalid subsector definitions')
        params = {'year': year, 'gas': GAS, 'gadmId': COUNTRY}
        payload, endpoint = client.get('/sources/emissions', params)
        validated = validate_aggregate(payload, year, definitions, subdefinitions)
        print(f'Validated {len(definitions)} sectors, {len(subdefinitions)} '
              'subsectors and all 12 months', flush=True)

        # Independent filtered queries catch ignored filters, inconsistent snapshots,
        # or aggregate hierarchy problems beyond arithmetic within one response.
        for sector, in sorted(validated['sectors']):
            control, _ = client.get('/sources/emissions', dict(params, sectors=sector))
            checked = validate_aggregate(control, year, [sector])
            close(checked['annual'], validated['sectors'][(sector,)],
                  f'Independent {sector} annual query')
            expected = {k: v for k, v in validated['observations'].items()
                        if k[0] == sector}
            require(set(checked['observations']) == set(expected),
                    'Filtered sector query changes subsector coverage')
            for key, value in expected.items():
                close(checked['observations'][key], value,
                      f'Independent sector/subsector/month query: {key}')
        noforest, _ = client.get('/sources/emissions', dict(params, sectors='all_no_forest'))
        noforest_checked = validate_aggregate(noforest, year,
                                              set(definitions) - {'forestry-and-land-use'})
        expected_noforest = sum(v for (s,), v in validated['sectors'].items()
                                if s != 'forestry-and-land-use')
        close(noforest_checked['annual'], expected_noforest,
              'Website all_no_forest annual control')

        sources, page_count = source_pages(client, params)
        full_sources = {str(row['id']): row for row in sources}
        sector_sources, sector_pages = {}, {}
        for sector in sorted(definitions):
            filtered, pages = source_pages(client, dict(params, sectors=sector))
            sector_pages[sector] = pages
            for source in filtered:
                key = str(source['id'])
                require(key not in sector_sources, 'Source assigned to two sectors')
                sector_sources[key] = source
        require(full_sources == sector_sources,
                'Unfiltered source records differ from independent sector queries')
        print(f'Fetched {len(sources)} unique sources across {page_count} pages '
              '(including terminal empty/null page), independently verified '
              'against every sector', flush=True)
        source_rows = []
        source_totals = defaultdict(Decimal)
        source_counts = Counter()
        for source in sources:
            group = (source['sector'], source['subsector'])
            require(group in validated['subsectors'], 'Unknown source classification')
            quantity = number(source['emissionsQuantity'])
            source_totals[group] += quantity
            source_counts[group] += 1
            centroid = source.get('centroid') or {}
            values = [COUNTRY, year, GAS, source['id'], source['name'],
                      *group, source.get('sourceType'), source.get('assetType'),
                      centroid.get('latitude'), centroid.get('longitude'),
                      centroid.get('srid'), quantity, quantity / MILLION,
                      source.get('emissionsFactor'), source.get('emissionsFactorUnits'),
                      source.get('activity'), source.get('activityUnits'),
                      source.get('capacity'), source.get('capacityUnits'),
                      source.get('capacityFactor'), 'v7', BASE + '/sources', started]
            source_rows.append(dict(zip(SOURCE_FIELDS, values)))
        write_csv(support_stage / f'available_sources_{year}.csv',
                  SOURCE_FIELDS, source_rows)

        rows = make_rows(validated, year, endpoint, started)
        staged_csv = stage / output.name
        saved = write_csv(staged_csv, FIELDS, rows)
        verify_saved(saved, validated, year)
        reconciliation = []
        for (sector, subsector), value in sorted(validated['subsectors'].items()):
            difference = value - source_totals[(sector, subsector)]
            reconciliation.append({
                'sector': sector, 'subsector': subsector,
                'national_aggregate_tco2e': value,
                'available_source_sum_tco2e': source_totals[(sector, subsector)],
                'aggregate_minus_available_sources_tco2e': difference,
                'available_source_count': source_counts[(sector, subsector)],
                'source_coverage_status': 'reconciled_within_tolerance'
                if abs(difference) <= TOLERANCE else
                'aggregate_differs_from_available_source_detail',
            })
        report = {
            'validation_status': 'passed', 'country': COUNTRY, 'year': year,
            'gas': GAS, 'extraction_started_at_utc': started,
            'extraction_completed_at_utc': datetime.now(timezone.utc).isoformat(),
            'scope': 'Complete published national monthly subsector aggregates; '
                     'all available annual source-list detail saved separately',
            'national_monthly_csv_rows': len(rows),
            'sector_count': len(definitions), 'subsector_count': len(subdefinitions),
            'months': list(range(1, 13)), 'source_count': len(sources),
            'source_pages_including_terminal_empty': page_count,
            'source_request_page_size': 10000,
            'independent_source_pages_by_sector': sector_pages,
            'zero_annual_source_rows': sum(number(r['emissionsQuantity']) == 0
                                            for r in sources),
            'zero_monthly_rows': sum(v == 0 for v in validated['observations'].values()),
            'negative_monthly_rows': sum(v < 0 for v in validated['observations'].values()),
            'tolerance_tonnes': TOLERANCE,
            'national_including_land_use_mtco2e': validated['annual'] / MILLION,
            'national_excluding_land_use_mtco2e': expected_noforest / MILLION,
            'sector_annual_mtco2e': {s: v / MILLION
                                    for (s,), v in sorted(validated['sectors'].items())},
            'checks': [
                'All live sector and subsector definitions represented',
                '12 distinct months per subsector; no duplicate keys',
                'Correct country, year and gas on every observation',
                'No missing, null or non-finite emissions; reported zeros retained',
                'Monthly subsectors reconcile to monthly sectors and national totals',
                'Monthly observations reconcile to every annual subsector and sector',
                'Annual sector and subsector sums reconcile to national annual total',
                'All 10 sector-filtered requests reconcile at subsector/month level',
                'all_no_forest query reconciles to the website default scope',
                'Source pagination exhausted through an empty/null page; identifiers unique',
                'All source IDs and fields match an independent extraction by sector',
                'Saved CSV read back: every field, key, sign and quantity preserved',
                'Exact tonnes-to-Mt conversions verified on saved rows',
            ],
            'national_csv_sha256': hashlib.sha256(staged_csv.read_bytes()).hexdigest(),
            'source_detail_reconciliation': reconciliation,
            'limitations': [
                'Completeness means all records published by these API endpoints '
                'for Uganda, 2024 and co2e_100yr; it does not establish inventory truth.',
                'Source-list sums are not national totals. Gaps are reported, not '
                'assigned to invented facilities or districts.',
                'Negative national rows may be net land balances, not gross removals.',
                'API version v7 is not an inventory release identifier. Raw responses, '
                'retrieval times and hashes record this snapshot.',
            ],
        }
        json_write(support_stage / 'validation.json', report)
        json_write(support_stage / 'requests.json', client.requests)
        support_stage.rename(support)
        staged_csv.rename(output)
    print(json.dumps({k: report[k] for k in [
        'validation_status', 'national_monthly_csv_rows', 'sector_count',
        'subsector_count', 'source_count', 'national_including_land_use_mtco2e',
        'national_excluding_land_use_mtco2e', 'sector_annual_mtco2e',
    ]}, indent=2, default=str))
    print(f'Created {output}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--year', type=int, default=2024)
    parser.add_argument('--output', type=Path,
                        default=ROOT / 'data/exports/new-climatetrace_uganda_data.csv')
    args = parser.parse_args()
    require(2021 <= args.year <= datetime.now(timezone.utc).year,
            'Year is outside the documented API range')
    export(args.year, args.output)


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""Build the Uganda complete-inventory package for Qlik from the Climate TRACE v7 API.

National subsector aggregates are the authoritative totals (Ref_National).
Source records are the detail (Fact_Emissions facility rows). One national
residual row per subsector, year and gas makes every aggregation sum to the
national figure. Source sums and national aggregates are never added together.
"""
import argparse
import csv
import gzip
import hashlib
import json
import re
import shutil
import subprocess
import tempfile
from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlencode

from enrich_climate_trace_uganda_districts import DISTRICTS, load_polygons, locate_district
from export_climatetrace_uganda import (
    BASE, COUNTRY, TOLERANCE, close, number, require, source_pages, validate_aggregate,
)

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT / 'data/exports/uganda-complete-inventory'
QVS_TEMPLATE = ROOT / 'scripts/qlik/UGA_complete_inventory.qvs'
YEARS = tuple(range(2015, 2026))
GASES = ('co2e_100yr', 'co2e_20yr', 'co2', 'ch4', 'n2o')
HEADLINE_GAS = 'co2e_100yr'
LAND_USE = 'forestry-and-land-use'
RESIDUAL_NAME = 'Uganda – not attributed to individual sources'
MILLION = Decimal(1_000_000)
# Spec acceptance criteria for 2024, co2e_100yr, in MtCO2e.
ACCEPT_2024 = {'total_excluding_land_use': (Decimal('63.5'), Decimal('0.3')),
               'agriculture': (Decimal('34.1'), Decimal('0.2'))}
STAMPS = ('data_version', 'release_date', 'download_date')
REF_FIELDS = ['country', 'sector', 'subsector', 'year', 'gas', 'national_emissions',
              'is_land_use', *STAMPS]
FACT_FIELDS = ['country', 'asset_id', 'asset_name', 'sector', 'subsector', 'year', 'gas',
               'emissions_quantity', 'lat', 'lon', 'district', 'admin_level', 'ct_source_type',
               'source_type', 'allocation_method', 'is_land_use', *STAMPS]
RECON_FIELDS = ['sector', 'subsector', 'year', 'gas', 'national_tonnes', 'source_sum_tonnes',
                'source_count', 'missing_tonnes', 'missing_pct', 'pattern', 'residual_generated',
                'residual_tonnes', 'post_residual_diff_pct', 'check_pass']


def release_stamp(download_date):
    """Data release recorded in config/climateTrace.js; the API does not report one."""
    text = (ROOT / 'config/climateTrace.js').read_text(encoding='utf-8')
    block = text[text.index('TRACE_RELEASE'):]
    version = re.search(r'version:\s*"([^"]+)"', block).group(1)
    published = re.search(r'published_at:\s*"([^"]+)"', block).group(1)
    return {'data_version': f'climate-trace-api-v7; data-release-{version}',
            'release_date': published, 'download_date': download_date}


def pct(part, whole):
    return part / abs(whole) * 100 if whole else Decimal(0)


def reconcile(year, gas, national, sources, stamp, district_of=None):
    """Return (fact_rows, recon_rows) for one year and gas.

    national: {(sector, subsector): Decimal tonnes}. sources: normalized source dicts.
    A year/gas with no source list at all becomes one national-only row per subsector.
    """
    has_source_list = bool(sources)
    facts, recon = [], []
    source_sum = defaultdict(Decimal)
    source_count = defaultdict(int)
    for s in sources:
        group = (s['sector'], s['subsector'])
        require(group in national, f'Source {s["id"]} has unknown classification {group}')
        require(s['year'] == year and s['gas'] == gas, 'Source year or gas differs from request')
        source_sum[group] += s['emissions']
        source_count[group] += 1
        district = district_of(s) if district_of else ''
        facts.append(dict(
            country=COUNTRY, asset_id=str(s['id']), asset_name=s['name'], sector=s['sector'],
            subsector=s['subsector'], year=year, gas=gas, emissions_quantity=s['emissions'],
            lat=s['lat'], lon=s['lon'], district=district,
            admin_level='district' if district else 'country',
            ct_source_type=s['source_type'], source_type='Facility',
            allocation_method='climate_trace_source_location',
            is_land_use=int(s['sector'] == LAND_USE), **stamp))
    for (sector, subsector), value in sorted(national.items()):
        src = source_sum[(sector, subsector)]
        missing = value - src
        residual = Decimal(0)
        method = ''
        if not has_source_list:
            pattern = 'No source list'
            if value != 0:
                residual, method = value, 'national_only_no_source_list'
        elif abs(missing) > TOLERANCE:
            # Every gap is closed, whatever its size or sign, so sums match climatetrace.org.
            pattern = 'National-only' if source_count[(sector, subsector)] == 0 else 'Partial'
            residual, method = missing, 'national_residual_not_allocated'
        else:
            pattern = 'Reconciled'
        if residual:
            facts.append(dict(
                country=COUNTRY, asset_id=f'UGA-{subsector}-RESIDUAL', asset_name=RESIDUAL_NAME,
                sector=sector, subsector=subsector, year=year, gas=gas,
                emissions_quantity=residual, lat='', lon='', district='', admin_level='country',
                ct_source_type='', source_type='National residual', allocation_method=method,
                is_land_use=int(sector == LAND_USE), **stamp))
        post = src + residual - value
        recon.append(dict(
            sector=sector, subsector=subsector, year=year, gas=gas, national_tonnes=value,
            source_sum_tonnes=src, source_count=source_count[(sector, subsector)],
            missing_tonnes=missing, missing_pct=pct(missing, value), pattern=pattern,
            residual_generated=int(bool(residual)), residual_tonnes=residual,
            post_residual_diff_pct=pct(post, value),
            check_pass=int(abs(post) <= TOLERANCE)))
    return facts, recon


def acceptance(facts, refs, recon, years_requested):
    """Spec section 7 checks. Returns {name: (passed, detail)}."""
    results = {}
    failing = [r for r in recon if not r['check_pass']]
    results['every_subsector_year_gas_matches_national'] = (
        not failing, f'{len(failing)} failing groups' + (
            f'; first: {[(r["sector"], r["subsector"], r["year"], r["gas"]) for r in failing[:5]]}'
            if failing else ''))
    headline = [r for r in facts if r['year'] == 2024 and r['gas'] == HEADLINE_GAS]
    if headline:
        totals = {
            'total_excluding_land_use': sum(r['emissions_quantity'] for r in headline
                                            if r['sector'] != LAND_USE) / MILLION,
            'agriculture': sum(r['emissions_quantity'] for r in headline
                               if r['sector'] == 'agriculture') / MILLION,
        }
        for name, (expected, spread) in ACCEPT_2024.items():
            results[f'2024_{name}'] = (abs(totals[name] - expected) <= spread,
                                       f'{totals[name]:.3f} Mt (expected {expected} ± {spread})')
    rows = facts + refs
    missing_stamp = sum(1 for r in rows if not all(r.get(k) for k in STAMPS))
    results['version_fields_on_every_row'] = (missing_stamp == 0, f'{missing_stamp} rows missing')
    wrong_year = sum(1 for r in rows if r['year'] not in years_requested)
    results['no_unexpected_year_labels'] = (wrong_year == 0, f'{wrong_year} rows')
    national = defaultdict(Decimal)
    summed = defaultdict(Decimal)
    for r in refs:
        national[(r['year'], r['gas'], r['sector'])] += r['national_emissions']
    for r in facts:
        summed[(r['year'], r['gas'], r['sector'])] += r['emissions_quantity']
    off = [k for k in national | summed
           if round(national[k] / MILLION, 1) != round(summed[k] / MILLION, 1)]
    results['every_sector_year_gas_shows_same_mt_as_national'] = (
        not off, f'{len(off)} sector/year/gas totals differ at 0.1 Mt' + (
            f'; first: {sorted(off)[:5]}' if off else ''))
    keys = [(r['asset_id'], r['year'], r['gas']) for r in facts]
    duplicates = len(keys) - len(set(keys))
    results['unique_asset_year_gas'] = (duplicates == 0, f'{duplicates} duplicates')
    return results


class Client:
    """curl client that archives each raw response gzipped, with its SHA-256."""

    def __init__(self, directory):
        self.directory = directory
        self.requests = []

    def get(self, path, params=None):
        url = BASE + path + ('?' + urlencode(params) if params else '')
        result = subprocess.run([
            'curl', '-sS', '--fail-with-body', '--retry', '4', '--retry-delay', '2',
            '--retry-max-time', '120', '--connect-timeout', '15', '--max-time', '90', url,
        ], check=True, capture_output=True)
        body = result.stdout
        payload = json.loads(body, parse_float=Decimal)
        filename = f'{len(self.requests) + 1:04d}.json.gz'
        (self.directory / filename).write_bytes(gzip.compress(body, mtime=0))
        self.requests.append({
            'url': url, 'raw_file': f'raw/{filename}',
            'retrieved_at_utc': datetime.now(timezone.utc).isoformat(),
            'sha256': hashlib.sha256(body).hexdigest(), 'bytes': len(body)})
        return payload, url


def fetch_year_gas(client, year, gas, sectors, subsectors):
    params = {'year': year, 'gas': gas, 'gadmId': COUNTRY}
    payload, _ = client.get('/sources/emissions', params)
    validated = validate_aggregate(payload, year, sectors, subsectors, gas=gas)
    for sector, in sorted(validated['sectors']):
        control, _ = client.get('/sources/emissions', dict(params, sectors=sector))
        checked = validate_aggregate(control, year, [sector], gas=gas)
        close(checked['annual'], validated['sectors'][(sector,)],
              f'{year} {gas} independent {sector} query')
        for key, value in checked['subsectors'].items():
            close(value, validated['subsectors'][key], f'{year} {gas} {key} sector query')
    noforest, _ = client.get('/sources/emissions', dict(params, sectors='all_no_forest'))
    noforest_checked = validate_aggregate(noforest, year, set(sectors) - {LAND_USE}, gas=gas)
    close(noforest_checked['annual'],
          sum(v for (s,), v in validated['sectors'].items() if s != LAND_USE),
          f'{year} {gas} all_no_forest control')
    raw_sources, pages = source_pages(client, params)
    sources = []
    for s in raw_sources:
        centroid = s.get('centroid') or {}
        sources.append(dict(
            id=s['id'], name=s.get('name') or '', sector=s['sector'], subsector=s['subsector'],
            source_type=s.get('sourceType') or '', year=s['year'], gas=s['gas'],
            emissions=number(s['emissionsQuantity']),
            lat=centroid.get('latitude', ''), lon=centroid.get('longitude', '')))
    return validated, sources, pages


def plain(value):
    # Qlik does not reliably parse exponent notation such as 0E-20.
    return format(value, 'f') if isinstance(value, Decimal) else value


def write_csv(path, fields, rows):
    with path.open('w', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=fields, lineterminator='\n')
        writer.writeheader()
        writer.writerows({k: plain(v) for k, v in row.items()} for row in rows)


def build(output, years, gases):
    output = output.resolve()
    require(not output.exists(), 'Output already exists; choose a new --output to keep snapshots')
    started = datetime.now(timezone.utc)
    stamp = release_stamp(started.date().isoformat())
    polygons = load_polygons(DISTRICTS)
    cache, unresolved = {}, set()

    def district_of(source):
        if source['lat'] in ('', None) or source['lon'] in ('', None):
            return ''
        try:
            return locate_district({'latitude': source['lat'], 'longitude': source['lon']},
                                   polygons, cache)
        except ValueError:
            unresolved.add(str(source['id']))
            return ''

    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.uganda-inventory-', dir=output.parent) as td:
        stage = Path(td) / 'package'
        raw = stage / 'raw'
        raw.mkdir(parents=True)
        client = Client(raw)
        sectors, _ = client.get('/definitions/sectors')
        subsectors, _ = client.get('/definitions/subsectors')
        facts, refs, recon, summary = [], [], [], []
        for year in years:
            for gas in gases:
                validated, sources, pages = fetch_year_gas(client, year, gas, sectors, subsectors)
                national = {k: v for k, v in validated['subsectors'].items()}
                for (sector, subsector), value in sorted(national.items()):
                    refs.append(dict(country=COUNTRY, sector=sector, subsector=subsector, year=year,
                                     gas=gas, national_emissions=value,
                                     is_land_use=int(sector == LAND_USE), **stamp))
                f, r = reconcile(year, gas, national, sources, stamp, district_of)
                facts.extend(f)
                recon.extend(r)
                summary.append(dict(
                    year=year, gas=gas, source_records=len(sources), source_pages=pages,
                    residual_rows=sum(x['residual_generated'] for x in r),
                    national_including_land_use_tonnes=validated['annual'],
                    national_excluding_land_use_tonnes=sum(
                        v for (s,), v in validated['sectors'].items() if s != LAND_USE)))
                print(f'{year} {gas}: {len(sources)} sources, '
                      f'{summary[-1]["residual_rows"]} residual rows', flush=True)
        results = acceptance(facts, refs, recon, set(years))
        report = {
            'validation_status': 'passed' if all(ok for ok, _ in results.values()) else 'failed',
            'acceptance': {k: {'passed': ok, 'detail': d} for k, (ok, d) in results.items()},
            'scope': {'country': COUNTRY, 'years': list(years), 'gases': list(gases),
                      'headline_gas': HEADLINE_GAS, 'api': BASE},
            'residual_rule': 'national minus source sum, in every sector, whenever the gap '
                             'exceeds 0.01 t (either sign); whole subsector when the year/gas '
                             'has no source list',
            **stamp,
            'extraction_started_at_utc': started.isoformat(),
            'extraction_completed_at_utc': datetime.now(timezone.utc).isoformat(),
            'request_count': len(client.requests),
            'rows': {'Fact_Emissions': len(facts), 'Ref_National': len(refs),
                     'reconciliation': len(recon)},
            'unresolved_district_source_ids': sorted(unresolved),
            'by_year_gas': summary,
            'limitations': [
                'The API does not report a data release; data_version uses the release last '
                'checked on climatetrace.org/data and recorded in config/climateTrace.js.',
                'Residual rows are national estimates with no location; they are not facilities.',
                'Source lists are not published before 2021, so 2015-2020 are national-only.',
                'Source lists are fetched unfiltered and checked for duplicates and terminal '
                'pages; national aggregates are also checked sector by sector.',
            ],
        }
        if report['validation_status'] != 'passed':
            print(json.dumps(report['acceptance'], indent=2, default=str))
            raise ValueError('Acceptance checks failed; package not published')
        write_csv(stage / 'Ref_National.csv', REF_FIELDS, refs)
        write_csv(stage / 'Fact_Emissions.csv', FACT_FIELDS, facts)
        write_csv(stage / f'reconciliation_{years[0]}-{years[-1]}.csv', RECON_FIELDS, recon)
        report['sha256'] = {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                            for p in sorted(stage.glob('*.csv'))}
        (stage / 'validation.json').write_text(json.dumps(report, indent=2, default=str) + '\n')
        (stage / 'requests.json').write_text(json.dumps(client.requests, indent=2) + '\n')
        shutil.copyfile(QVS_TEMPLATE, stage / QVS_TEMPLATE.name)
        stage.rename(output)
    print(json.dumps(report['acceptance'], indent=2, default=str))
    print(f'Created {output}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument('--years', type=int, nargs='+', default=list(YEARS))
    parser.add_argument('--gases', nargs='+', default=list(GASES), choices=GASES)
    args = parser.parse_args()
    build(args.output, tuple(sorted(args.years)), tuple(args.gases))


if __name__ == '__main__':
    main()

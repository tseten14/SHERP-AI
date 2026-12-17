"""Regression checks for omissions, accounting errors and broken pagination.

Run: python3 -m unittest discover -s scripts -p test_export_climatetrace_uganda.py -v
"""
import copy
import csv
import tempfile
import unittest
from decimal import Decimal
from pathlib import Path

from export_climatetrace_uganda import (
    FIELDS, GAS, ROOT, add_source_page, make_rows, number, validate_aggregate,
    source_pages, verify_saved, write_csv,
)


def fixture():
    # Includes a reported zero and a land sink large enough to reverse net total.
    groups = [('agriculture', 'livestock', 10),
              ('agriculture', 'reported-zero', 0),
              ('forestry-and-land-use', 'removals', -15)]
    monthly = [{'year': 2024, 'month': m, 'gas': GAS, 'emissionsQuantity': -5}
               for m in range(1, 13)]
    sector_months, summaries, observations = [], [], []
    for sector, subsector, quantity in groups:
        summaries.append(dict(sector=sector, subsector=subsector, gas=GAS,
                              emissionsQuantity=quantity * 12))
        for month in range(1, 13):
            observations.append(dict(year=2024, month=month, sector=sector,
                                     subsector=subsector, gas=GAS,
                                     emissionsQuantity=quantity))
    for sector, value in [('agriculture', 10), ('forestry-and-land-use', -15)]:
        for month in range(1, 13):
            sector_months.append(dict(year=2024, month=month, sector=sector,
                                      gas=GAS, emissionsQuantity=value))
    return {
        'location': {'country': 'UGA', 'gadmId': 'UGA'},
        'totals': {'summaries': [dict(gas=GAS, emissionsQuantity=-60)],
                   'timeseries': monthly},
        'sectors': {'summaries': [
            dict(sector='agriculture', gas=GAS, emissionsQuantity=120),
            dict(sector='forestry-and-land-use', gas=GAS, emissionsQuantity=-180)],
                    'timeseries': sector_months},
        'subsectors': {'summaries': summaries, 'timeseries': observations},
    }


class ExportIntegrityTests(unittest.TestCase):
    def setUp(self):
        self.payload = fixture()

    def test_preserves_negative_balance_and_reported_zeros(self):
        checked = validate_aggregate(self.payload, 2024)
        self.assertEqual(checked['annual'], -60)
        rows = make_rows(checked, 2024, 'https://example.test', 'snapshot')
        self.assertEqual(len(rows), 36)
        self.assertEqual(sum(r['emissions_tco2e'] < 0 for r in rows), 12)
        self.assertEqual(sum(r['quantity_status'] == 'reported_zero' for r in rows), 12)

    def test_rejects_missing_month_even_when_totals_still_exist(self):
        self.payload['subsectors']['timeseries'].pop()
        with self.assertRaisesRegex(ValueError, 'subsector/month'):
            validate_aggregate(self.payload, 2024)

    def test_rejects_missing_zero_subsector_even_when_sums_match(self):
        self.payload['subsectors']['summaries'] = [
            r for r in self.payload['subsectors']['summaries']
            if r['subsector'] != 'reported-zero']
        self.payload['subsectors']['timeseries'] = [
            r for r in self.payload['subsectors']['timeseries']
            if r['subsector'] != 'reported-zero']
        with self.assertRaisesRegex(ValueError, 'subsector definitions'):
            validate_aggregate(self.payload, 2024,
                               expected_subsectors=['livestock', 'reported-zero', 'removals'])

    def test_rejects_duplicate_month(self):
        self.payload['subsectors']['timeseries'].append(
            copy.deepcopy(self.payload['subsectors']['timeseries'][0]))
        with self.assertRaisesRegex(ValueError, 'Duplicate'):
            validate_aggregate(self.payload, 2024)

    def test_rejects_wrong_scope(self):
        for field, value in [('year', 2023), ('gas', 'co2e_20yr'), ('month', 13)]:
            payload = fixture()
            payload['subsectors']['timeseries'][0][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                validate_aggregate(payload, 2024)
        self.payload['location']['gadmId'] = 'UGA.1_1'
        with self.assertRaisesRegex(ValueError, 'geography'):
            validate_aggregate(self.payload, 2024)

    def test_nulls_nonfinite_and_boolean_are_not_zero(self):
        for value in [None, float('nan'), float('inf'), True]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                number(value)

    def test_rejects_disagreement_with_national_control(self):
        self.payload['totals']['summaries'][0]['emissionsQuantity'] = 60
        with self.assertRaisesRegex(ValueError, 'national annual'):
            validate_aggregate(self.payload, 2024)

    def test_rejects_changes_hidden_by_offsetting_quantities(self):
        # Country sum remains identical, but the subsector values are wrong.
        self.payload['subsectors']['timeseries'][0]['emissionsQuantity'] += 1
        self.payload['subsectors']['timeseries'][1]['emissionsQuantity'] -= 1
        with self.assertRaisesRegex(ValueError, 'subsectors / sector'):
            validate_aggregate(self.payload, 2024)

    def test_exact_csv_roundtrip_and_saved_value_tampering(self):
        checked = validate_aggregate(self.payload, 2024)
        rows = make_rows(checked, 2024, 'https://example.test?a=1&b=2', 'snapshot')
        with tempfile.TemporaryDirectory() as folder:
            saved = write_csv(Path(folder) / 'test.csv', FIELDS, rows)
        verify_saved(saved, checked, 2024)
        saved[0]['emissions_mtco2e'] = '1'
        with self.assertRaisesRegex(ValueError, 'conversion'):
            verify_saved(saved, checked, 2024)

    def test_duplicate_source_page_is_not_silently_deduplicated(self):
        source = dict(id=123, year=2024, country='UGA', gas=GAS, emissionsQuantity=0)
        rows, seen = [], set()
        add_source_page(rows, seen, [source], 2024)
        with self.assertRaisesRegex(ValueError, 'Duplicate source'):
            add_source_page(rows, seen, [source], 2024)

    def test_wrong_source_geography_and_null_quantity_fail(self):
        for country, value in [('KEN', 1), ('UGA', None)]:
            source = dict(id=123, year=2024, country=country, gas=GAS,
                          emissionsQuantity=value)
            with self.subTest(country=country), self.assertRaises(ValueError):
                add_source_page([], set(), [source], 2024)

    def test_short_page_does_not_end_extraction_and_null_is_terminal(self):
        source = dict(id=123, year=2024, country='UGA', gas=GAS, emissionsQuantity=0)

        class FakeClient:
            offsets = []

            def get(self, path, params):
                self.offsets.append(params['offset'])
                return ([source] if params['offset'] == 0 else None), 'url'

        client = FakeClient()
        sources, pages = source_pages(client, {'year': 2024})
        self.assertEqual(client.offsets, [0, 1])
        self.assertEqual(pages, 2)
        self.assertEqual(sources, [source])

    def test_repeated_source_page_fails_instead_of_hiding_omissions(self):
        source = dict(id=123, year=2024, country='UGA', gas=GAS, emissionsQuantity=0)

        class FakeClient:
            def get(self, path, params):
                return [source], 'url'

        with self.assertRaisesRegex(ValueError, 'Duplicate source'):
            source_pages(FakeClient(), {'year': 2024})

    def test_saved_live_csv_is_complete_and_matches_captured_raw_payload(self):
        import json
        support = ROOT / 'data/exports/new-climatetrace_uganda_data_support'
        if not support.exists():
            self.skipTest('Run the live extractor first')
        requests = json.loads((support / 'requests.json').read_text())
        raw = next(r for r in requests if '/sources/emissions?' in r['url']
                   and '&sectors=' not in r['url'])
        payload = json.loads((support / raw['raw_file']).read_text(), parse_float=Decimal)
        checked = validate_aggregate(payload, 2024)
        with (ROOT / 'data/exports/new-climatetrace_uganda_data.csv').open() as stream:
            saved = list(csv.DictReader(stream))
        verify_saved(saved, checked, 2024)
        self.assertEqual(len(saved), 816)
        agriculture = sum(number(r['emissions_tco2e']) for r in saved
                          if r['sector'] == 'agriculture')
        self.assertLess(abs(agriculture / 1_000_000 - Decimal('34.0638145146974')),
                        Decimal('0.000001'))


if __name__ == '__main__':
    unittest.main()

"""Residual and acceptance rules for the Uganda complete-inventory package.

Run: python3 -m unittest discover -s scripts -p test_build_uganda_complete_inventory.py -v
"""
import csv
import json
import unittest
from decimal import Decimal

from build_uganda_complete_inventory import (
    DEFAULT_OUTPUT, GASES, LAND_USE, RESIDUAL_NAME, acceptance, plain, reconcile,
)

D = Decimal
STAMP = {'data_version': 'climate-trace-api-v7; data-release-test',
         'release_date': '2026-10-29', 'download_date': '2026-11-02'}


def source(sid, sector, subsector, value, year=2024, gas='co2e_100yr'):
    return dict(id=sid, name=f'Source {sid}', sector=sector, subsector=subsector,
                source_type='point-source', year=year, gas=gas, emissions=D(value),
                lat=0.3, lon=32.5)


def by_subsector(rows):
    return {r['subsector']: r for r in rows}


class ResidualRuleTests(unittest.TestCase):
    def run_case(self, national, sources, year=2024, gas='co2e_100yr'):
        return reconcile(year, gas, {k: D(v) for k, v in national.items()}, sources, STAMP)

    def test_every_gap_above_a_hundredth_of_a_tonne_is_closed(self):
        national = {('waste', 'small'): 1000000, ('waste', 'tiny'): 1000, ('waste', 'exact'): 1000}
        sources = [source(1, 'waste', 'small', '999000'), source(2, 'waste', 'tiny', '999.995'),
                   source(3, 'waste', 'exact', '1000')]
        facts, recon = self.run_case(national, sources)
        residuals = by_subsector(r for r in facts if r['source_type'] == 'National residual')
        self.assertEqual(set(residuals), {'small'})
        self.assertEqual(residuals['small']['emissions_quantity'], D(1000))
        self.assertTrue(all(r['check_pass'] for r in recon))

    def test_sources_above_national_get_a_negative_residual(self):
        facts, recon = self.run_case({('transportation', 'road'): 100},
                                     [source(1, 'transportation', 'road', '100.2')])
        residual = [r for r in facts if r['source_type'] == 'National residual']
        self.assertEqual(residual[0]['emissions_quantity'], D('-0.2'))
        self.assertEqual(sum(r['emissions_quantity'] for r in facts), D(100))
        self.assertTrue(recon[0]['check_pass'])

    def test_small_overshoot_is_closed_to_the_hundredth_of_a_tonne(self):
        _, recon = self.run_case({('waste', 'site'): 10}, [source(1, 'waste', 'site', 10)])
        self.assertTrue(recon[0]['check_pass'])
        _, recon = self.run_case({('waste', 'site'): 10}, [source(1, 'waste', 'site', '10.02')])
        self.assertTrue(recon[0]['check_pass'])
        self.assertEqual(recon[0]['residual_tonnes'], D('-0.02'))

    def test_national_only_and_partial_patterns(self):
        national = {('agriculture', 'soils'): 600, ('manufacturing', 'cement'): 360,
                    ('agriculture', 'pasture'): 100}
        sources = [source(1, 'manufacturing', 'cement', 80), source(2, 'agriculture', 'pasture', 100)]
        facts, recon = self.run_case(national, sources)
        patterns = {r['subsector']: r['pattern'] for r in recon}
        self.assertEqual(patterns, {'soils': 'National-only', 'cement': 'Partial',
                                    'pasture': 'Reconciled'})
        residual = by_subsector(r for r in facts if r['source_type'] == 'National residual')
        self.assertEqual(residual['soils']['asset_id'], 'UGA-soils-RESIDUAL')
        self.assertEqual(residual['soils']['asset_name'], RESIDUAL_NAME)
        self.assertEqual(residual['soils']['admin_level'], 'country')
        self.assertEqual((residual['soils']['lat'], residual['soils']['lon']), ('', ''))
        self.assertEqual(residual['cement']['emissions_quantity'], D(280))

    def test_land_use_gaps_are_closed_like_other_sectors(self):
        facts, recon = self.run_case({(LAND_USE, 'removals'): -500, (LAND_USE, 'fires'): 200},
                                     [source(1, LAND_USE, 'removals', -499),
                                      source(2, LAND_USE, 'fires', '199.5')])
        residual = by_subsector(r for r in facts if r['source_type'] == 'National residual')
        self.assertEqual(residual['removals']['emissions_quantity'], D(-1))
        self.assertEqual(residual['fires']['emissions_quantity'], D('0.5'))
        self.assertTrue(all(r['is_land_use'] == 1 for r in residual.values()))
        self.assertTrue(all(r['check_pass'] for r in recon))

    def test_year_without_source_list_is_national_only_including_land_use(self):
        national = {('agriculture', 'soils'): 600, (LAND_USE, 'removals'): -900,
                    ('waste', 'zero'): 0}
        facts, recon = self.run_case(national, [], year=2018)
        values = {r['subsector']: r['emissions_quantity'] for r in facts}
        self.assertEqual(values, {'soils': D(600), 'removals': D(-900)})
        self.assertTrue(all(r['allocation_method'] == 'national_only_no_source_list' for r in facts))
        self.assertEqual({r['pattern'] for r in recon}, {'No source list'})
        self.assertTrue(all(r['check_pass'] for r in recon))

    def test_gases_stay_separate_measures(self):
        national = {('agriculture', 'soils'): 10}
        rows = [self.run_case(national, [], year=2018, gas=g)[0][0] for g in GASES]
        self.assertEqual([r['gas'] for r in rows], list(GASES))
        self.assertEqual(len({(r['asset_id'], r['year'], r['gas']) for r in rows}), len(GASES))

    def test_source_with_wrong_year_or_unknown_subsector_is_rejected(self):
        with self.assertRaisesRegex(ValueError, 'year or gas'):
            self.run_case({('waste', 'site'): 10}, [source(1, 'waste', 'site', 10, year=2021)])
        with self.assertRaisesRegex(ValueError, 'unknown classification'):
            self.run_case({('waste', 'site'): 10}, [source(1, 'waste', 'other', 10)])

    def test_version_fields_on_every_row(self):
        facts, _ = self.run_case({('waste', 'site'): 10, ('waste', 'other'): 5},
                                 [source(1, 'waste', 'site', 4)])
        for row in facts:
            self.assertTrue(all(row[k] for k in STAMP))


class AcceptanceTests(unittest.TestCase):
    def test_flags_failures_missing_stamps_and_wrong_years(self):
        facts, recon = reconcile(2024, 'co2e_100yr', {('transportation', 'road'): D(100)},
                                 [source(1, 'transportation', 'road', 90)], STAMP)
        recon[0]['check_pass'] = 0
        facts[0]['download_date'] = ''
        facts[0]['year'] = 2021
        results = acceptance(facts, [], recon, {2024})
        for name in ('every_subsector_year_gas_matches_national', 'version_fields_on_every_row',
                     'no_unexpected_year_labels'):
            self.assertFalse(results[name][0], name)

    def test_flags_sector_totals_that_display_differently(self):
        refs = [dict(year=2024, gas='co2e_100yr', sector='agriculture',
                     national_emissions=D('34063814'), **STAMP)]
        facts = [dict(year=2024, gas='co2e_100yr', sector='agriculture', asset_id='a',
                      source_type='Facility', emissions_quantity=D('34049978'), **STAMP)]
        results = acceptance(facts, refs, [], {2024})
        self.assertFalse(results['every_sector_year_gas_shows_same_mt_as_national'][0])
        facts[0]['emissions_quantity'] = D('34063814')
        results = acceptance(facts, refs, [], {2024})
        self.assertTrue(results['every_sector_year_gas_shows_same_mt_as_national'][0])

    def test_plain_numbers_never_use_exponent_notation(self):
        self.assertEqual(plain(D('0E-20')), '0.00000000000000000000')
        self.assertEqual(plain(D('1.5E+3')), '1500')
        self.assertNotIn('E', plain(D('-2.5E-7')))


class PublishedPackageTests(unittest.TestCase):
    def test_published_package_meets_acceptance_criteria(self):
        if not DEFAULT_OUTPUT.exists():
            self.skipTest('Run scripts/build_uganda_complete_inventory.py first')
        report = json.loads((DEFAULT_OUTPUT / 'validation.json').read_text())
        self.assertEqual(report['validation_status'], 'passed')
        self.assertTrue(all(v['passed'] for v in report['acceptance'].values()))
        with (DEFAULT_OUTPUT / 'Fact_Emissions.csv').open(newline='') as stream:
            rows = [r for r in csv.DictReader(stream)
                    if r['year'] == '2024' and r['gas'] == 'co2e_100yr']
        total = sum(D(r['emissions_quantity']) for r in rows if r['sector'] != LAND_USE) / 10**6
        agriculture = sum(D(r['emissions_quantity']) for r in rows
                          if r['sector'] == 'agriculture') / 10**6
        self.assertEqual(round(total, 1), D('63.5'))
        self.assertEqual(round(agriculture, 1), D('34.1'))
        self.assertTrue((DEFAULT_OUTPUT / 'UGA_complete_inventory.qvs').exists())


if __name__ == '__main__':
    unittest.main()

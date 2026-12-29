import unittest
from unittest.mock import patch

from app import analytics, forecast


class Forecast(unittest.TestCase):
    def test_rolling_backtest_three_horizons(self):
        self.assertEqual(forecast.predict([0,0]), {})
        self.assertIsNone(forecast.predict([100,200,300])['points'][0]['mae'])
        points = forecast.predict(list(range(12))*3)['points']
        self.assertEqual([p['value'] for p in points], [0,1,2])
        self.assertTrue(all(p['mae']==0 and p['tests']==12 for p in points))

    def test_cutoff_and_incomplete_offices(self):
        months = [analytics._shift('202609',i) for i in range(6)]
        ledger = [{'period':month, 'office':office, 'orders':0, 'revenue':100 if i<=3 else 100000}
                  for i,month in enumerate(months) for office in ('甲','乙')]
        data = dict(periods=months, ledger=ledger, offices=['甲','乙'], latest=months[-1], revision='r1')
        with patch('app.ops_store.snapshot',return_value=data):
            r = forecast.report({'period':'202612'})
            self.assertEqual(r['future'], ['202701','202702','202703'])
            self.assertEqual(r['rows'][0]['points'][0]['value'],200)
            self.assertEqual(r['rows'][1]['points'][0]['value'],0)
            self.assertNotIn('points',r['rows'][2])
            ledger[3]['revenue'] = None
            self.assertNotIn('points',forecast.report({'period':'202612'})['rows'][0])
            self.assertEqual(forecast.report({'period':'202612','office':'甲'})['rows'][0]['points'][0]['value'],100)
            with self.assertRaises(ValueError):
                forecast.report({'revision':'old'})

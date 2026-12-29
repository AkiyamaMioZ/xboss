import base64
from collections import OrderedDict
from datetime import datetime
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from app import analysis_model, forecast, forecast_review as review, learning, ops_store


class ForecastReview(unittest.TestCase):
    def setUp(self):
        db = Path(self.enterContext(TemporaryDirectory())) / 'review.db'
        self.enterContext(patch.object(learning, '_DB', db))
        self.enterContext(patch.object(ops_store, '_STAGED', OrderedDict()))
        self.enterContext(patch.dict(os.environ, XBOSS_SALES_CSV='', XBOSS_LEARNING_DB=str(db),
                                    XBOSS_CRM_API_BASE=''))
        self.enterContext(patch.object(learning.offline, 'kick'))
        learning.init(db)

    def upload(self, rows, base=''):
        raw = '月份,代表处,收入（元）,回款（元）\n' + rows
        file = dict(name='月报.csv', base64=base64.b64encode(raw.encode()).decode())
        p = ops_store.preview(dict(files=[file], mode='months' if base else 'replace', base=base))
        self.assertTrue(p['ok'], p['errors'])
        checks = [g['check'] for g in p['review']['groups'] if g['check']]
        return ops_store.commit(dict(token=p['token'], checks=checks, reason='已核实月报'))['current']['revision']

    def test_frozen_forecast_monthly_updates_and_full_replacement(self):
        first = self.upload('202601,甲,10,10\n202602,甲,20,20\n202603,甲,30,30')
        fields = dict(period='202603', revision=first, value=1)
        with patch.object(learning, '_now', return_value=datetime(2026,3,31,18)):
            self.assertTrue(review.save(fields)['created'])
        pending, = review.review(dict(source='saved'))['rows']
        self.assertEqual((pending['value'], pending['reason']), (2000, '待实际月报'))
        amended = self.upload('202603,甲,60,0', first)
        with self.assertRaises(ValueError):
            review.save(fields)
        duplicate = review.save(dict(fields, revision=amended))
        self.assertFalse(duplicate['created'])
        self.assertEqual(duplicate['revision'], first)
        self.assertEqual(review.report({})['saved'], duplicate['saved_at'])
        actual = self.upload('202604,甲,40,0', amended)
        with self.assertRaises(ValueError):
            review.save(dict(fields, revision=actual))
        result = review.review(dict(source='saved'))
        row, = result['rows']
        self.assertEqual((row['revision'], row['value'], row['actual'], row['error']), (first, 2000, 4000, 2000))
        self.assertEqual(result['stats'], dict(n=1, mae=2000, wape=.5, bias=2000, over=0, under=1))
        self.assertEqual(review.review({})['rows'][-1]['value'], 3000)
        self.assertEqual(review.review(dict(source='saved', office='甲'))['rows'], [])
        self.assertIsNone(review.review(dict(source='saved', metric='cash'))['stats']['wape'])
        self.assertIsNone(review.review(dict(source='saved', metric='cash'))['rows'][0]['ratio'])
        self.assertEqual(review.review(dict(source='saved', horizon=2))['rows'][0]['value'], 2000)
        self.upload('202604,甲,4000,0')
        self.assertEqual(review.review(dict(source='saved'))['rows'], [])

    def test_late_saves_are_visible_but_excluded(self):
        rev = self.upload('202601,甲,10,10\n202602,甲,20,20\n202603,甲,30,30')
        with patch.object(learning, '_now', return_value=datetime(2026,4,1)):
            review.save(dict(period='202603', revision=rev))
        self.upload('202604,甲,90,0\n202605,甲,40,0', rev)
        late = review.review(dict(source='saved'))
        self.assertEqual(late['rows'][0]['reason'], '期内或事后保存')
        self.assertEqual(late['rows'][0]['error'], 7000)
        self.assertEqual(late['stats']['n'], 0)
        self.assertEqual(late['detail']['parts'][0]['trend']['n'], 0)
        self.assertEqual(review.review(dict(source='saved', horizon=2))['stats']['n'], 1)

    def test_replay_recomputes_horizons_at_each_origin(self):
        for h in (1, 2, 3):
            report = review.review(dict(span=24, horizon=h))
            for row in report['rows']:
                if row['reason']:
                    continue
                original = forecast.report(dict(period=row['origin']))['rows'][0]['points'][h-1]
                self.assertEqual((row['value'], row['method']), (original['value'], original['method']))
            self.assertGreater(report['stats']['n'], 8)
            d = report['detail']
            self.assertEqual(sum(r['error'] for r in d['parts']), d['item']['error'])
            self.assertEqual(sum(g['n'] for g in d['groups']), report['stats']['n'])
            first = next(row for row in report['rows'] if not row['reason'])
            past = review.review(dict(span=24, horizon=h, target=first['target']))['detail']
            self.assertTrue(all(p['trend']['n'] == 1 for p in past['parts']))

    def test_office_reconciliation_and_missing_data(self):
        data = dict(revision='r1', latest='202606', periods=['20260'+str(i) for i in range(1,7)], offices=['甲','乙','丙'])
        data['ledger'] = [dict(period=p, office=office, revenue=amount)
                          for office, values in [('甲', [-2,-2,-3,6,10,10]), ('乙', [1,1,0,-5,None,0])]
                          for p, amount in zip(data['periods'], values)]
        data['ledger'].append(dict(period='202606', office='丙', revenue=1000))
        with patch.object(ops_store, 'snapshot', return_value=data):
            result = review.review(dict(horizon=1))
            self.assertEqual(result['rows'][-2]['reason'], '实际值不完整')
            self.assertEqual(result['stats']['n'], 1)
            detail = result['detail']
            self.assertEqual(sum(p['value'] for p in detail['parts']), -2)
            self.assertEqual(sum(p['error'] for p in detail['parts']), 3)
            self.assertGreater(detail['offsets'], 0)
            self.assertEqual(review.review(dict(horizon=2))['rows'][-1]['reason'], '代表处范围变化')
            self.assertEqual(review.review(dict(office='甲'))['stats']['n'], 3)
        for bad in [dict(metric='pay'), dict(horizon=4), dict(source='fake'), dict(span=-10)]:
            with self.assertRaises(ValueError):
                review.review(bad)

    def test_analysis_uses_verified_aggregates_and_requires_external_consent(self):
        result = review.review({})
        item = result['detail']['item']
        fields = dict(target=item['target'], revision=result['revision'], error=99)
        valid = dict(id='M1', question='收入是否跨月确认？', verify='核对验收日期和入账期间')
        answer = dict(checks=[dict(valid, id='R42'), dict(valid, question='金额是123吗？'), valid, valid])
        with patch('app.local_ai.generate', return_value=answer) as model:
            checks = review.analyze(fields)['checks']
            self.assertEqual(len(checks), 1)
            self.assertEqual(checks[0]['evidence']['error'], item['error'])
            sent = json.dumps(model.call_args.args[1], ensure_ascii=False)
            for office in ops_store.current()['offices']:
                self.assertNotIn(office, sent)
            with self.assertRaises(ValueError):
                review.analyze(dict(fields, target='200001'))
            model.assert_called_once()
        with patch.dict(os.environ, XBOSS_CRM_API_BASE='https://example.org/v1',
                        XBOSS_CRM_API_KEY='fake', XBOSS_CRM_MODEL='test'), patch.object(analysis_model, 'build_opener') as call:
            with self.assertRaisesRegex(ValueError, '确认'):
                review.analyze(fields)
            call.assert_not_called()
            response = call.return_value.open.return_value.__enter__.return_value
            response.read.return_value = json.dumps(dict(choices=[dict(message=dict(content=json.dumps(answer)))]))
            verified = review.analyze(dict(fields, consent='example.org'))
            self.assertEqual(verified['checks'], checks)
            request = call.return_value.open.call_args.args[0]
            self.assertEqual(request.full_url, 'https://example.org/v1/chat/completions')
            self.assertEqual(json.loads(json.loads(request.data)['messages'][1]['content']),
                             json.loads(sent))

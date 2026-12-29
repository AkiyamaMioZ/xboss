"""Confirm the CRM owns its activity history and exposes only local partner totals."""
import csv
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from app import analytics, learning, server


class SalesActivity(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.dict('os.environ', XBOSS_SALES_CSV=''))
        self.enterContext(patch.object(learning, '_DB', self.root / 'qa.db'))
        learning.init(learning._DB)
        self.now = self.enterContext(patch.object(learning, '_now', return_value=datetime(2026, 12, 31)))

    def get(self, workspace='local', path='workspace'):
        return server.api('GET', 'crm/' + path, {'workspace': [workspace]}, {})

    def post(self, action, snapshot=None, **data):
        snapshot = snapshot or self.get()
        return server.api('POST', 'crm/' + action, {}, dict(data, workspace=snapshot['workspace'],
                                                           revision=snapshot['revision']))

    def plan(self):
        key = self.post('customer', name='东湖科技', office='武汉')['customer']
        self.post('plan', customer=key, contact='杨工', purpose='确认试用', due='2026-12-31')
        return key

    def test_deal_confirmation_identity_and_chronology(self):
        key = self.plan()
        deal = dict(customer=key, product='服务器', code='A01', outcome='won', contract='X007', closed='2026-12-24')
        with self.assertRaises(ValueError):
            self.post('deal', **deal)
        self.post('deal', **deal, confirmed=True)
        with self.assertRaises(ValueError):
            self.post('deal', **dict(deal, code='A02'), confirmed=True)
        visit = dict(customer=key, contact='甲', deal='A01', channel='现场拜访', notes='预算已批')
        for dt in ('2026-12-01','2026-12-24','2026-12-25'):
            self.post('visit', **visit, day=dt)
        other = self.post('customer', name='同项不同人')['customer']
        with self.assertRaises(ValueError):
            self.post('visit', **dict(visit,customer=other), day='2026-12-23')
        with self.assertRaises(ValueError):
            self.post('visit', **visit, day='2026-12-23', emp_id='H0001')
        self.post('deal', customer=key, code='A03', product='服务器', outcome='open')
        self.post('visit', **dict(visit,deal='A03'), day='2026-12-23')
        result = self.post('discovery')
        self.assertEqual(result['products'][0]['average'], 1)
        self.assertEqual(result['excluded'], 2)
        self.assertNotIn('probability', result['live'][0]['estimate'])
        self.assertEqual(len(self.get()['visits']), 4)

    def test_discovery_checks_phrases_and_keeps_outcomes_out_of_model(self):
        data = self.get('demo')
        with patch.dict('os.environ', XBOSS_CRM_API_BASE=''), patch('app.local_ai.generate',
                return_value={'terms':['采购要求','虚构词','已成交','<script>',0]}) as model:
            analysis = self.post('discovery', data, model=True)
        self.assertEqual(analysis['extracted'], ['采购要求'])
        payload = str(model.call_args.args[1])
        self.assertNotIn('演示联系人', payload)
        self.assertNotIn('outcome', payload)
        self.assertTrue(all(0<d['estimate']['probability']<1 for d in analysis['live']))
        self.assertEqual(analysis['closed'],48)
        self.assertEqual(len(analysis['live']),8)
        self.assertEqual(self.get()['deals'], [])
        with patch.dict('os.environ', XBOSS_CRM_API_BASE='https://example.invalid/v1',
                        XBOSS_CRM_API_KEY='unused', XBOSS_CRM_MODEL='test'):
            with self.assertRaisesRegex(ValueError,'确认'):
                self.post('discovery', data, model=True)

    def test_latest_evidence_uses_corresponding_historical_window(self):
        from app.crm_discovery import _estimate
        past = [dict(product='服务器', signals=[[],[],[],['预算已批'],['暂停']], code=str(i),
                     outcome='won' if i < 8 else 'lost') for i in range(16)]
        live = dict(product='服务器', signals=[['预算不足'],[],[],['预算已批']])
        self.assertEqual(_estimate(live, past)['n'], 16)
        live['signals'][-1]=['暂停']
        self.assertNotIn('probability', _estimate(live, past))

    def test_demo_does_not_leak_or_reseed_on_new_day(self):
        demo = self.get('demo')
        self.assertTrue(demo['visits'])
        self.assertEqual(self.get()['customers'], [])
        self.assertEqual(self.get()['visits'], [])
        visit = demo['visits'][0]
        with self.assertRaises(ValueError):
            self.post('plan', customer=visit['customer'], contact='杨工', purpose='演示', due=demo['today'])
        self.plan()
        self.now.return_value = datetime(2027, 1, 1)
        self.assertEqual(self.get()['customers'][0]['plan']['days'], -1)
        self.assertEqual(self.get('demo')['visits'], demo['visits'])
        self.assertEqual(self.get('demo')['revision'], demo['revision'])

    def test_reassignment_requires_confirmation_and_model_api_verifies_output(self):
        import json
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        from threading import Thread
        from app import local_ai

        snapshot = self.get('demo')
        r = next(r for r in snapshot['visits'] if r['deal'])
        with self.assertRaisesRegex(ValueError, '确认'):
            self.post('visit', snapshot, **dict(r, deal=''))
        self.assertEqual(self.get('demo')['revision'], snapshot['revision'])
        requests = []

        class Fixture(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def reply(self, result):
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps(result).encode())

            def do_GET(self):
                self.reply({'data':[{'id':'fixture'}]})

            def do_POST(self):
                requests.append((self.path, json.loads(self.rfile.read(int(self.headers['Content-Length'])))))
                content = json.dumps({'terms':['正式报价','不存在的短语']})
                self.reply({'choices':[{'message':{'content':content}}]})

        with ThreadingHTTPServer(('127.0.0.1',0), Fixture) as srv:
            thread = Thread(target=srv.serve_forever, daemon=True)
            thread.start()
            try:
                with patch.dict('os.environ', XBOSS_CRM_API_BASE=''), patch.multiple(
                        local_ai, MODEL='fixture', BASE=f'http://127.0.0.1:{srv.server_port}/v1/', _pause=0, _status=None):
                    result = self.post('discovery', snapshot, model=True)
            finally:
                srv.shutdown()
                thread.join()
        self.assertEqual(requests[0][0], '/v1/chat/completions')
        self.assertNotIn('DEMO-', str(requests))
        self.assertEqual(result['state'], 'model')
        self.assertEqual(result['extracted'], ['正式报价'])

    def test_no_demo_deals_in_local_workspace(self):
        with self.assertRaises(ValueError):
            self.post('demo-deals',confirmed=True)
        self.assertFalse(self.get()['deals'])

    def test_visit_edit_and_cancel_are_separate(self):
        key = self.plan()
        visit = dict(customer=key, contact='杨工', day='2026-12-30', channel='电话沟通', notes='沟通试用')
        self.post('visit', **visit)
        self.assertEqual(self.get()['customers'][0]['plan']['days'], 0)
        with self.assertRaises(ValueError):
            self.post('visit', **visit, complete=True)
        visit.update(channel='现场拜访')
        self.post('visit', **visit)
        self.assertEqual(self.get()['customers'][0]['plan']['days'], 0)
        self.post('visit', **dict(visit, day='2026-12-31'), complete=True, followup='再次联调', due='2027-01-06')
        state = self.get()
        self.assertEqual(state['customers'][0]['plan']['days'], 6)
        latest = state['visits'][0]
        self.post('visit', **dict(latest, notes='确认联调'), complete=True)
        self.assertEqual(self.get()['customers'][0]['plan']['purpose'], '再次联调')
        self.post('cancel', customer=key)
        after = self.get()
        self.assertNotIn('plan', after['customers'][0])
        self.assertEqual(len(after['visits']), 3)
        self.assertEqual(after['visits'][0]['notes'], '确认联调')

    def test_failed_save_rolls_back_plan_and_visit(self):
        key = self.plan()
        before = self.get()
        valid = dict(customer=key, contact='王工', day=before['today'], channel='现场拜访', notes='测试', complete=True)
        for change in [dict(due='2027-01-01'), dict(due='2026-12-30', followup='复查'),
                       dict(day='2027-01-01'), dict(day='2026-02-30'), dict(notes='   '),
                       dict(contact=''), dict(notes='a' * 3001), dict(channel='未到场')]:
            with self.subTest(case=list(change)), self.assertRaises(ValueError):
                self.post('visit', before, **dict(valid, **change))
        self.assertEqual(self.get(), before)
        self.post('visit', before, **valid)
        with self.assertRaisesRegex(ValueError, '台账已更新'):
            self.post('visit', before, **valid)
        self.assertNotIn('plan', self.get()['customers'][0])
        self.assertEqual(len(self.get()['visits']), 1)

    def test_csv_directory_uses_codes_not_names_and_imports_no_visits(self):
        path = self.root / 'customers.csv'
        with path.open('w', encoding='utf-8-sig', newline='') as out:
            writer = csv.writer(out)
            writer.writerow(analytics.LABELS.values())
            for i, (period, code, name) in enumerate([('202601', '0001', '曾用名'), ('202602', '0001', '同名'),
                                                       ('202602', '0002', '同名')]):
                writer.writerow([period, 'CN-' + str(i), '北京代表处', '政企', '金融部', '计算', '产品甲',
                                 '金融', '银行', code, name, '项目甲', '设备收入', '100'])
        with patch.dict('os.environ', XBOSS_SALES_CSV=str(path)):
            state = self.get('')
            self.assertEqual(state['workspace'], 'local')
            self.assertFalse(state['demo_available'])
            self.assertEqual(state['visits'], [])
            self.assertEqual({c['code']: c['name'] for c in state['customers']}, {'0001': '同名', '0002': '同名'})
            with self.assertRaises(ValueError):
                self.get('demo')
            self.post('visit', customer='c:0001', day=state['today'], notes='交流', contact='张工', channel='线上会议')
            with self.assertRaises(ValueError):
                self.post('visit', **dict(self.get()['visits'][0], customer='c:0002'))
        self.assertEqual(self.get()['visits'], [])

    def test_partner_summary_returns_only_aggregate_fields_and_matching_source(self):
        summary = self.get('demo', 'partners')['summary']
        self.assertEqual(set(summary), {'as_of', 'total', 'core', 'actions', 'due'})
        self.assertGreater(summary['total'], 0)
        self.assertIsNone(self.get('local', 'partners')['summary'])

    def test_navigation_keeps_process_and_results_distinct(self):
        for text, expected in [('打开销售分析', 'sales.html'), ('最近要拜访哪些客户？', 'sales.html?view=plans'),
                               ('打开交流纪要', 'sales.html?view=visits'), ('打开销售结果', 'overview.html'),
                               ('打开人力资源', 'hr-efficiency.html'), ('打开人效录入', 'hr-data.html'),
                               ('打开人效分析', 'insights.html?mode=hr')]:
            with self.subTest(text=text):
                result = server.api('POST', 'ops/query', {}, {'text': text})
                self.assertEqual(result['url'], expected)

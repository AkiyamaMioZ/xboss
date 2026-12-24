"""在临时库验证三类台账的预览、差异分页和强制确认。"""
from base64 import b64encode
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from app import learning, ops_store, server


def file(text, name='测试.csv'):
    return dict(name=name, base64=b64encode(text.encode()).decode())


def checks(preview):
    return [g['check'] for g in preview['review']['groups'] if g['check']]


class ReviewTests(unittest.TestCase):
    def setUp(self):
        db = Path(self.enterContext(TemporaryDirectory())) / 'review.db'
        self.enterContext(patch.object(learning, '_DB', db))
        self.enterContext(patch.dict('os.environ', XBOSS_SALES_CSV='', XBOSS_MODEL=''))
        self.enterContext(patch.object(learning.offline, 'kick'))
        learning.init(db)

    def post(self, path, **body):
        return server.api('POST', 'ops/' + path, {}, body)

    def preview(self, text, domain='operations', **options):
        p = self.post('preview', domain=domain, files=[file(text)], deduplicate=True, **options)
        self.assertTrue(p['ok'], p['errors'])
        return p

    def adopt(self, p, domain='operations'):
        return self.post('commit', token=p['token'], base=p['base'], domain=domain,
                         reason='核对原始台账', checks=checks(p))['current']

    def test_exact_normalized_duplicates_conflicts_and_single_use(self):
        one = file('月份,代表处,收入（万元）\n202611,华东,1')
        two = file('月份,代表处,收入\n2026-11,华东,10000.00', '另一个来源.csv')
        p = self.post('preview', files=[one, two], deduplicate=True)
        self.assertTrue(p['ok'])
        self.assertEqual(p['review']['counts']['duplicates'], 1)
        self.assertEqual(p['counts']['ledger'], 1)
        self.assertIn('另一个来源', str(p['review']['page']))
        with self.assertRaisesRegex(ValueError, '确认'):
            self.post('commit', token=p['token'])
        self.adopt(p)
        with self.assertRaisesRegex(ValueError, '失效'):
            self.adopt(p)
        self.assertEqual(ops_store.snapshot()['ledger'][0]['revenue'], 1000000)
        p = self.post('preview', files=[one, file('月份,代表处,收入\n202611,华东,9999.99')], deduplicate=True)
        self.assertFalse(p['token'])
        self.assertIn('收入', p['errors'][0]['message'])

    def test_monthly_diff_missing_keys_and_exact_confirmation_set(self):
        head = '月份,代表处,收入\n'
        base = self.adopt(self.preview(head + '202611,甲,1\n202611,乙,2\n202610,甲,1'))
        args = dict(mode='months', base=base['revision'])
        text = head + '202611,甲,2\n202611,丙,1'
        p = self.preview(text, **args)
        self.assertEqual(p['review']['counts'], dict(added=1, removed=1, changed=1, unchanged=1, duplicates=0))
        self.assertEqual(len(checks(p)), 2)
        self.assertIn('2.00 元', str(p['review']['page']))
        other = self.preview(text, **args)
        for ids, reason in [(checks(other), '同文件另一次预览'), (checks(p)[:1], '缺项'),
                            ([checks(p)[0]] * 2, '重复'), (True, '跳过'), (checks(p), ' ')]:
            with self.assertRaisesRegex(ValueError, '确认'):
                self.post('commit', token=p['token'], checks=ids, reason=reason, review={})
            self.assertEqual(ops_store.current(), base)
        active = self.adopt(p)
        self.assertEqual(active['review']['reason'], '核对原始台账')
        self.assertNotIn(p['token'], str(active))
        with self.assertRaisesRegex(ValueError, '版本'):
            self.adopt(other)
        again = self.preview(text, mode='months', base=active['revision'])
        self.assertEqual(again['review']['counts']['unchanged'], 3)
        self.assertFalse(checks(again))

    def test_cross_period_and_ordinary_change(self):
        head = '会计期,代表处,固定码,阶段\n'
        base = self.adopt(self.preview(head + '202611,甲,P1,立项'))
        ordinary = self.preview(head + '202611,甲,P1,签约')
        self.assertFalse(checks(ordinary))
        self.assertEqual(ordinary['review']['counts']['changed'], 1)
        move = self.preview(head + '202612,乙,P1,签约', mode='months', base=base['revision'])
        self.assertEqual(len(checks(move)), 1)
        self.assertIn('代表处', str(move['review']['page']))
        with self.assertRaisesRegex(ValueError, '关键变更'):
            self.post('commit', token=move['token'], confirmed=True)
        self.adopt(move)
        same = self.preview(head + '202612,乙,P1,签约\n202611,甲,P1,立项')
        self.assertFalse(checks(same))

    def test_paging_bound_to_preview_and_owner(self):
        p = self.preview('月份,代表处,收入\n' + '\n'.join(f'202611,代表处{i},1' for i in range(45)))
        args = dict(token=p['token'], group='新增记录', offset=40)
        self.assertEqual(len(self.post('differences', **args)['rows']), 5)
        with self.assertRaises(ValueError):
            self.post('differences', uid='other', **args)
        with self.assertRaises(ValueError):
            self.post('differences', **dict(args, offset=-1))
        self.adopt(p)
        with self.assertRaises(ValueError):
            self.post('differences', **args)

    def test_paid_regression_and_later_recovery(self):
        head = '月份,代表处,单据号,应收原值,累计已收,到期日\n'
        start = self.adopt(self.preview(head+'202609,甲,F1,100,60,20261201'))
        for amount, risk in [(80, False), (50, True)]:
            p = self.preview(head+f'202610,甲,F1,100,{amount},20261201', mode='months', base=start['revision'])
            self.assertEqual(bool(checks(p)), risk)
            if risk:
                self.assertIn('累计已收', str(p['review']['page']))
                self.assertIn('60.00 元', str(p['review']['page']))
                self.assertIn('50.00 元', str(p['review']['page']))

    def test_partner_multiple_map_lines_preserve_assignment(self):
        head = '伙伴编码,伙伴名称,类别,负责人工号\n'
        a, b = 'P01,甲,医疗,01', 'P01,甲,教育,02'
        p = self.preview(head+'\n'.join((a,b,a)), 'partner')
        self.assertEqual(p['review']['counts']['duplicates'], 1)
        self.adopt(p,'partner')
        reordered = self.preview(head+'\n'.join((b,a)), 'partner')
        self.assertFalse(checks(reordered))
        p = self.preview(head+'P01,甲,医疗,02\nP01,甲,教育,01', 'partner')
        self.assertTrue(checks(p))
        self.assertIn('负责人工号', str(p['review']['page']))

    def test_hr_identity_overrides_and_conflicting_employees(self):
        head = '工号,姓名,部门,岗位,年度目标（万元）\n'
        row = '001,甲,研发,工程师,10'
        p = self.preview(head+row+'\n'+row, 'hr')
        self.assertEqual(p['count'], 1)
        self.assertEqual(p['review']['counts']['duplicates'], 1)
        self.adopt(p,'hr')
        base = server.api('GET', 'hr/sources', {}, {})['base']
        server.api('POST','hr/edit',{},dict(base=base,scope='person',key='001',field='target',value=20))
        changed = self.preview(head+row.replace('研发','销售'), 'hr')
        self.assertEqual(len(checks(changed)), 2)
        with self.assertRaisesRegex(ValueError,'确认'):
            server.api('POST','hr/commit',{},dict(token=changed['token'],base=changed['base']))
        self.adopt(changed,'hr')
        bad = self.post('preview', domain='hr', files=[file(head+row+'\n'+row.replace('甲','乙'))], deduplicate=True)
        self.assertFalse(bad['token'])
        self.assertIn('姓名',str(bad['errors']))

    def test_partner_contract_reassignment_and_duplicate_conflict(self):
        head = '伙伴编码,伙伴名称,负责人工号,合同号\n'
        p = self.preview(head+'A,甲,01,C1\nB,乙,02,C2', 'partner')
        self.adopt(p,'partner')
        p = self.preview(head+'A,甲,03,C2\nB,乙,02,C1', 'partner')
        self.assertIn('归属伙伴',str(p['review']['page']))
        self.assertIn('负责人工号',str(p['review']['page']))
        with self.assertRaisesRegex(ValueError, '确认'):
            self.post('commit', domain='partner', token=p['token'], base=p['base'])
        self.adopt(p,'partner')
        bad = self.post('preview', domain='partner', deduplicate=True, files=[file(head+'A,甲,01,C1\nB,乙,02,C1')])
        self.assertFalse(bad['token'])
        self.assertIn('冲突',str(bad['errors']))

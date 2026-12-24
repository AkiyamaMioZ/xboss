"""企业报表的汇总标识、币种和金额单位不能悄悄改变经营结论。"""
import base64
from collections import OrderedDict
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from app import learning, operations, ops_io, ops_store


def upload(text, name='月报.csv'):
    return dict(name=name, base64=base64.b64encode(text.encode()).decode())


class ImportSafetyTests(unittest.TestCase):
    def setUp(self):
        db = Path(self.enterContext(TemporaryDirectory())) / 'sandbox.db'
        self.enterContext(patch.object(learning, '_DB', db))
        self.enterContext(patch.object(ops_store, '_STAGED', OrderedDict()))
        self.enterContext(patch.dict(os.environ, XBOSS_SALES_CSV='', XBOSS_LEARNING_DB=str(db)))
        self.enterContext(patch.object(learning.offline, 'kick'))
        learning.init(db)

    def preview(self, *files, **params):
        return ops_store.preview(dict(files=list(files), **params))

    def commit(self, result):
        self.assertTrue(result['ok'], result['errors'])
        checks = [g['check'] for g in result['review']['groups'] if g['check']]
        return ops_store.commit(dict(token=result['token'], checks=checks, reason='已核对单位和代表处'))['current']

    def reject(self, result, row, field, message):
        self.assertFalse(result['ok'])
        self.assertFalse(result['token'])
        error = result['errors'][0]
        self.assertEqual((error['row'], error['field']), (row, field))
        self.assertIn(message, error['message'])

    def test_totals_cannot_double_count_income_or_create_fake_invoice_and_project(self):
        for label in ('合 计', '合　计', '总  计：', '合计（2家）', '华东小计(2)', '小计：华东',
                      '总计（含总部）', '合计数', 'Grand Total', 'TOTAL', '华东 Sub total', '汇总【全部】',
                      '华南（小计）', '【总计】', '全部（可比）'):
            with self.subTest(label=label):
                result = self.preview(upload('月份,代表处,收入,回款\n202611,甲,10,8\n'
                                             f'202611,乙,30,20\n202611,{label},40,28'))
                self.reject(result, 4, '代表处', '汇总行')
        result = self.preview(upload('月份,代表处,项目编号,项目金额\n202611,甲,合计（含验收）,40'))
        self.reject(result, 2, '项目编号', '汇总行')
        result = self.preview(upload('月份,代表处,单据号,应收原值,累计已收,到期日\n202611,甲,合 计,10,2,20261103'))
        self.reject(result, 2, '单据号', '汇总行')

    def test_currency_is_not_scale_and_money_headers_remain_explicit(self):
        good = upload('经营月报\n金额单位：万元,币种：CNY\n'
                      '会计期,办事处,币种,收入,回款（元）,订货（千元含税）\n'
                      '202611,甲,人民币,2,15,3\n202611,乙,CNY,4,12,2\n202611,丙,RMB,6,13,1')
        result = self.preview(good)
        sheet, = result['sheets']
        self.assertEqual(sheet['unit'], '万元')
        self.assertEqual(sheet['ignored'], [])
        self.assertEqual(sheet['normalized'], dict(revenue='20,000.00 元', cash='15.00 元', orders='3,000.00 元'))
        meta = self.commit(result)
        feed = operations.feed('核对', dict(period='202611', revision=meta['revision']))
        self.assertEqual({r['label']: r['actual'] for r in feed['indicators']},
                         {'订货': '6,000.00元', '收入': '120,000.00元', '回款': '40.00元'})

    def test_mixed_scales_are_located_and_unsupported_or_missing_currency_blocks_approval(self):
        for header, first, second, phrase in (
                ('金额单位', '万元', '元', '拆表'), ('单位', '千元', '万元', '拆表'),
                ('货币单位', '人民币万元', '亿元', '拆表'), ('币种', '人民币', '美元', '人民币'),
                ('currency_code', 'CNY', 'USD', '人民币'), ('币别', 'RMB', '港币', '人民币'),
                ('单位', '万美元', '美元', '人民币'), ('金额单位', '万元', '', '人民币'),
                ('币种', '人民币', '待核实', '人民币'), ('金额单位', '万元', '百万元', '人民币')):
            with self.subTest(header=header, value=second):
                result = self.preview(upload(f'会计期,代表处,{header},收入,回款\n'
                                             f'202611,甲,{first},10,8\n202611,乙,{second},30,20'))
                self.reject(result, 2 if first == '万美元' else 3, header, phrase)

    def test_metadata_cannot_override_amount_tokens_or_be_selected_as_a_business_key(self):
        for header, value, options, field, phrase in (
                ('收入（元）', '10', {}, '金额单位', '冲突'),
                ('收入', '10元', {}, '收入', '不一致'),
                ('收入', '10', {'unit': '元'}, '金额单位', '冲突'),
                ('收入', '10', {'fields': {'office': '金额单位'}}, '金额单位', '映射')):
            with self.subTest(header=header, value=value, options=options):
                p = self.preview(upload(f'会计期,代表处,金额单位,{header}\n202611,甲,万元,{value}'),
                                 mapping={'0:0': options})
                self.reject(p, 1 if 'fields' in options else 2, field, phrase)
        self.assertEqual(ops_io.suggested_fields('ledger', ['币种', '金额单位'], {},
                                                  {'office': '币种', 'cash': '金额单位'}), {})

    def test_normal_offices_and_nonfinancial_units_are_preserved(self):
        result = self.preview(upload('会计期,代表处,收入,单位\n202611,综合计划代表处,2,套\n'
                                     '202611,TotalEnergies 办事处,3,台\n202611,北京（东区）,4,个'))
        self.assertEqual(result['sheets'][0]['ignored'], ['单位'])
        meta = self.commit(result)
        self.assertEqual(set(meta['offices']), {'综合计划代表处', 'TotalEnergies 办事处', '北京（东区）'})
        data = upload('会计期,单位,收入\n202611,华东分公司,3\n202611,CAD事业部,4')
        self.commit(self.preview(data, mapping={'0:0': {'fields': {'office': '单位'}}}))
        self.assertEqual([r['office'] for r in ops_store.snapshot()['ledger']], ['华东分公司', 'CAD事业部'])

    def test_tax_annotations_do_not_hide_amount_scales_or_imply_tax_conversion(self):
        for name in ('收入（万元含税）', '收入（含税万元）', '营业收入【未税·人民币万元】',
                     '收入（万元，不含税）', '实收（不含增值税，万元）'):
            with self.subTest(name=name):
                mapping = {'0:0': {'table': 'ledger', 'fields': {'revenue': name}}} if name.startswith('实收') else {}
                self.commit(self.preview(upload(f'月份,代表处,{name}\n202611,甲,10'), mapping=mapping))
                self.assertEqual(ops_store.snapshot()['ledger'][0]['revenue'], 10_000_000)

    def test_monthly_replacement_rechecks_currency_and_keeps_original_evidence_with_nulls(self):
        start = self.commit(self.preview(
            upload('月度经营表\n会计期,代表处,币种,金额单位,收入,回款\n'
                   '202610,甲,人民币（CNY）,万元,10,5\n202611,甲,CNY,人民币万元,11,6', '经营.csv'),
            upload('月份\t代表处\t固定码\t单位名称\t阶段\t单位\t项目额\n'
                   '202611\t甲\tP1\t客户甲\t交付\t千元\t500', '项目.tsv'),
            upload(json.dumps([dict(月份=202611, 代表处='甲', 单据号='F1', 币别='CNY', 金额单位='元',
                                    应收原值=10000, 累计已收=2000, 到期日='20261101', 关联固定码='P1')]), '应收.json')))
        base = start['revision']
        snap = ops_store.snapshot()
        self.assertEqual(snap['projects'][0]['amount'], 50_000_000)
        self.assertEqual(snap['receivables'][0]['paid'], 200_000)
        opts = dict(base=base, mode='months')
        bad = self.preview(upload('月份,代表处,币别,收入\n202611,甲,USD,20'), **opts)
        self.reject(bad, 2, '币别', '人民币')
        self.assertEqual(ops_store.current()['revision'], base)
        update = self.preview(upload('月份,代表处,金额单位,收入,回款\n202611,甲,千元,200,\n'
                                     '202611,乙,千元人民币,10,0', '重报.csv'), **opts)
        self.assertEqual(update['update']['kept'], {'ledger': 1, 'projects': 1, 'receivables': 1})
        current = self.commit(update)
        changed = ops_store.snapshot()
        self.assertEqual(changed['projects'], snap['projects'])
        self.assertEqual(changed['receivables'], snap['receivables'])
        self.assertEqual(changed['ledger'][-1], snap['ledger'][0])
        self.assertEqual([r['cash'] for r in changed['ledger'][:2]], [None, 0])
        with self.assertRaisesRegex(ValueError, '已更新'):
            operations.evidence(dict(revision=base, period='202611'), ledger=True)
        history = operations.entity(dict(revision=current['revision'], source='ledger', period='202611', key='甲'))
        self.assertEqual([(r['sheet'], r['row']) for r in history['rows']], [('重报.csv', 2), ('经营.csv', 3)])
        feed = operations.feed('核对', dict(period='202611', revision=current['revision']))
        self.assertEqual([(r['label'], r['actual']) for r in feed['indicators']], [('收入', '210,000.00元')])
        ops_store.restore(dict(base=current['revision'], revision=base))
        self.assertEqual(ops_store.snapshot(), snap)

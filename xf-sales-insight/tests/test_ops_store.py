"""经营数据从源单元格到版本切换的验收。所有 SQLite 文件只在临时目录创建。"""
import base64
from collections import Counter, OrderedDict
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from io import BytesIO
import json
import os
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import zipfile

from app import analytics, learning, local_ai, ops_io, ops_store as store


def file(name, data, encoding='utf-8'):
    if isinstance(data, str):
        data = data.encode(encoding)
    return dict(name=name, base64=base64.b64encode(data).decode())


def rows(payload):
    return file('业务.json', json.dumps(payload, ensure_ascii=False))


def ledger(revenue=2, period='202611', office='华东'):
    return {'period': period, 'office': office, 'revenue': revenue}


def project(**changes):
    return dict(dict(会计期='202611', 代表处='华东', 固定码='AI-001', 项目名称='演示软件', 客户='客户甲',
                     阶段='实施中', 完成度='68%', 计划完成日='2026/12/8', 最后推进日='2026年11月5日'), **changes)


def receivable(**changes):
    return dict(dict(月份='2026-11', 办事处='华东', 单据号='F-01', 客户名='客户甲', 应收金额=55,
                     累计已收=12.34, 到期日='20261031', 关联项目='AI-001'), **changes)


def excel(extra='', *, epoch1904=False):
    """使用共享字符串、日期和百分比格式，独立于导出时使用的内联文本。"""
    out = BytesIO()
    ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    names = ['会计期', '代表处', '固定码', '完成率', '计划完成日', '项目金额（元）', '原始备注']
    entries = ''.join(f'<si><t>{n}</t></si>' for n in names)
    headers = ''.join(f'<c r="{chr(i+65)}3" t="s"><v>{i}</v></c>' for i in range(len(names)))
    serial = (date(2026, 11, 30) - (date(1904, 1, 1) if epoch1904 else date(1899, 12, 30))).days
    with zipfile.ZipFile(BytesIO(store.template())) as source, zipfile.ZipFile(out, 'w') as dest:
        for member in source.namelist():
            blob = source.read(member)
            if member == 'xl/workbook.xml' and epoch1904:
                blob = blob.replace(b'<sheets>', b'<workbookPr date1904="true"/><sheets>')
            if member == 'xl/styles.xml':
                blob = f'<styleSheet xmlns="{ns}"><numFmts><numFmt numFmtId="168" formatCode="00000"/></numFmts>' \
                       '<cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="10"/><xf numFmtId="168"/></cellXfs></styleSheet>'
            if member == 'xl/worksheets/sheet2.xml':
                blob = f'''<worksheet xmlns="{ns}"><sheetData>
                <row r="3">{headers}</row>
                <row r="7"><c r="A7" s="1"><v>{serial}</v></c><c r="B7" t="s"><v>7</v></c>
                <c r="C7" s="3"><v>43</v></c><c r="D7" s="2"><v>0.618</v></c>
                <c r="E7" s="1"><v>{serial+1}</v></c>
                {extra or '<c r="F7"><v>91531205.95999999</v></c>'}
                <c r="G7"><f>1+1</f><v>2</v></c></row>
                </sheetData></worksheet>'''
            dest.writestr(member, blob)
        dest.writestr('xl/sharedStrings.xml', f'<sst xmlns="{ns}">{entries}'
                      '<si><r><t>华</t></r><r><t>东</t></r><rPh><t>huadong</t></rPh></si></sst>')
    return file('项目.xlsx', out.getvalue())


class StoreTests(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(TemporaryDirectory())
        self.db = Path(folder) / 'test.db'
        self.enterContext(patch.object(learning, '_DB', self.db))
        self.enterContext(patch.object(store, '_STAGED', OrderedDict()))
        self.enterContext(patch.dict(os.environ, XBOSS_SALES_CSV=''))

    def preview(self, *files, **options):
        return store.preview(dict(files=list(files), **options))

    def save(self, *files, **options):
        result = self.preview(*files, **options)
        self.assertTrue(result['ok'], result['errors'])
        return store.commit(dict(token=result['token'], uid=options.get('uid', 'anon')))['current']

    def test_demo_scopes_and_independent_reconciliation(self):
        data = store.snapshot()
        by_office = Counter()
        for sale in analytics._demo():
            by_office[sale[0], sale[2]] += sale[-1]
        self.assertEqual(by_office, {(r['period'], r['office']): r['revenue'] for r in data['ledger']})
        self.assertEqual(len(data['periods']), 35)
        expected = {f'AI-{n:03d}' for n in range(1, 67)}
        projects = {(p['period'], p['code']): p for p in data['projects']}
        for month in data['periods']:
            self.assertEqual(expected, {key for p, key in projects if month == p})
        self.assertEqual(len(projects), 66 * 35)
        totals, seen = Counter(), set()
        for r in data['receivables']:
            self.assertTrue(r['amount'] >= r['paid'] >= 0)
            if r['project']:
                obj = projects[r['period'], r['project']]
                self.assertEqual((r['office'], r['customer']), (obj['office'], obj['customer']))
                if r['invoice'] not in seen:
                    totals[r['project']] += r['amount']
                    seen.add(r['invoice'])
                self.assertLessEqual(totals[r['project']], obj['amount'])
        prev = {r['code']: r for r in data['projects'] if r['period'] == '202610'}
        delayed = [p for p in projects.values() if p['period'] == '202611' and p['plan_date'] > prev[p['code']]['plan_date']]
        self.assertEqual(len(delayed), 2)
        self.assertTrue(any(r['period'] == '202611' and r['project'] in {p['code'] for p in delayed}
                            and r['paid'] < r['amount'] and r['due'] < '2026-11-30' for r in data['receivables']))

    def test_no_demo_when_external_sales_and_separate_import_context(self):
        demo = store.current()
        sample = file('示例.xlsx', store.template(True))
        imported = self.save(sample)
        self.assertTrue(imported['demo'])
        with patch.dict(os.environ, XBOSS_SALES_CSV='不读取此文件.csv'):
            cur = store.current()
            self.assertEqual(cur['source'], 'empty')
            self.assertEqual(cur['latest'], '')
            self.assertFalse(any(store.snapshot()[k] for k in ops_io.COLUMNS))
            self.assertEqual([cur], store.overview()['versions'])
            self.assertFalse(self.preview(sample)['ok'])
            for target in (demo, imported):
                with self.assertRaises(ValueError):
                    store.restore(dict(base=cur['revision'], revision=target['revision']))
            self.save(rows([ledger('8.00')]))
            self.assertEqual(store.snapshot()['ledger'][0]['revenue'], 800)
            self.assertEqual(store.snapshot()['projects'], [])
            self.assertEqual(store.snapshot()['receivables'], [])

    def test_csv_gb18030_aliases_units_and_title_line(self):
        data = file('经营.csv', '经营月报（单位：万元）\r\n月份,办事处,预算,费用金额（元）,差旅,'
                    '订单金额（千元）,营业收入,回款金额,毛利润,无关\r\n'
                    '2026年1月,南京代表处,0.3,"2,450.00",0.06,13.5,（0.011）,¥0.000001,1.3亿元,测试\r\n', 'gb18030')
        result = self.preview(data)
        self.assertEqual(result['sheets'][0]['ignored'], ['无关'])
        self.assertEqual(result['sheets'][0]['unit'], '万元')
        self.assertEqual(result['sheets'][0]['normalized']['cash'], '0.01 元')
        self.assertEqual(result['sheets'][0]['normalized']['orders'], '13,500.00 元')
        self.assertEqual(result['sheets'][0]['normalized']['revenue'], '-110.00 元')
        self.save(data)
        row, = store.snapshot()['ledger']
        self.assertEqual((row['period'], row['row']), ('202601', 3))
        self.assertEqual((row['budget'], row['expense'], row['travel']), (300000, 245000, 60000))
        self.assertEqual((row['orders'], row['revenue'], row['cash'], row['gross_profit']),
                         (1350000, -11000, 1, 13000000000))
        self.assertIsNone(row['order_target'])
        self.assertNotIn('无关', row)

    def test_manual_mapping_obeys_embedded_units_and_rejects_ambiguous_scale(self):
        for title in ('实到款（百万元）', '实到款（万元/元）', '实到款（USD）', '实到款占比'):
            data = file('经营.tsv', f'会计期\t代表处\t{title}\n202611\t华东\t2.1')
            mapping = {'0:0': dict(table='ledger', fields={'cash': title})}
            self.assertFalse(self.preview(data, mapping=mapping)['ok'])
        bad = file('经营.csv', '区域月报（单位：百万元）\n\n会计期,代表处,收入\n202611,华东,2')
        self.assertEqual(self.preview(bad)['errors'][0]['row'], 1)
        title = '实到款（万元，含税）'
        good = file('经营.tsv', f'会计期\t代表处\t{title}\n202611\t华东\t2.1')
        mapping = {'0:0': dict(table='ledger', unit='亿元', fields={'cash': title})}
        self.assertEqual(self.preview(good, mapping=mapping)['sheets'][0]['normalized']['cash'], '21,000.00 元')

    def test_tsv_manual_mapping_selects_only_chosen_columns(self):
        data = file('日报.tsv', 't\tcity\tamount\t附记\n2024/02/29\t北京代表处\t2.07\t不应保存\n', 'utf-16')
        first = self.preview(data)
        self.assertFalse(first['ok'])
        self.assertEqual(first['sheets'][0]['table'], '')
        mapping = {'0:0': dict(table='ledger', unit='万元',
                               fields=dict(period='t', office='city', expense='amount'))}
        version = self.save(data, mapping=mapping)
        self.assertEqual(version['counts'], dict(ledger=1, projects=0, receivables=0))
        row, = store.snapshot()['ledger']
        self.assertEqual(row['expense'], 2070000)
        self.assertIsNone(row['revenue'])
        self.assertFalse(b'base64' in self.db.read_bytes())
        self.assertNotIn('不应保存'.encode(), self.db.read_bytes())
        other = file('无关.txt', 'a\tb\n1\t2')
        self.assertFalse(self.preview(data, other, mapping=mapping)['ok'])
        mapping['1:0'] = dict(table='skip')
        self.assertTrue(self.preview(data, other, mapping=mapping)['ok'])

    def test_duplicate_headers_and_explicit_ambiguity_resolution(self):
        choices = file('账.csv', '会计期,代表处,收入,收入额\n202611,上海,2,3')
        self.assertFalse(self.preview(choices)['ok'])
        mapping = {'0:0': dict(fields={'revenue': '收入额'})}
        self.save(choices, mapping=mapping)
        self.assertEqual(store.snapshot()['ledger'][0]['revenue'], 300)
        mapping['0:0']['fields']['budget'] = '收入额'
        self.assertFalse(self.preview(choices, mapping=mapping)['ok'])
        self.assertFalse(self.preview(file('账.csv', '期间,代表处,收入,收入\n202601,沪,2,2'))['ok'])

    def test_json_cross_checks_and_independent_coverage(self):
        data = rows(dict(ledger=[ledger(0)], 重点项目=[project()], 应收账款=[receivable()]))
        self.save(data)
        active = store.snapshot()
        p, = active['projects']
        ar, = active['receivables']
        self.assertEqual(p['stage'], '交付')
        self.assertEqual(p['progress'], 68)
        self.assertEqual(p['plan_date'], '2026-12-08')
        self.assertEqual(p['updated'], '2026-11-05')
        self.assertIsNone(p['risk'])
        self.assertEqual((ar['row'], ar['amount'], ar['paid'], ar['due']), (1, 5500, 1234, '2026-10-31'))
        self.assertIsNone(active['ledger'][0]['cash'])
        self.assertEqual(active['ledger'][0]['revenue'], 0)
        for record in (receivable(客户名='其他'), receivable(办事处='其他')):
            error = self.preview(rows(dict(projects=[project()], receivables=[record])))
            self.assertFalse(error['ok'])
            self.assertEqual(error['errors'][0]['sheet'], '0:1')
            self.assertEqual(error['counts']['receivables'], 0)
        other = self.preview(rows(dict(projects=[project()], receivables=[receivable(关联项目='AI-099')])))
        self.assertTrue(other['ok'])
        self.assertTrue(any('没有关联固定码' in w['message'] for w in other['warnings']))

    def test_poisoned_amounts_dates_and_contradictions_have_no_token(self):
        for value in ('1,23', '12.', '1.001', '91531205.95999999', '1.5分', '¥-+12', '1,2,3',
                      '--', 'NaN', 'Inf', '1美元', 10**15):
            with self.subTest(value=value):
                p = self.preview(rows([ledger(value)]))
                self.assertFalse(p['ok'])
                self.assertEqual(p['token'], '')
                self.assertEqual(p['errors'][0]['field'], 'revenue')
                self.assertEqual(p['errors'][0]['row'], 1)
        for record in (project(完成度='101%'), project(阶段='待定'), project(阶段='已完成', 完成度='99'),
                       project(计划完成日='2025-02-29'), project(最后推进日='2026-12-01'),
                       project(固定码=''), ledger(period='202613'), ledger(office='合计'),
                       receivable(累计已收=56), receivable(累计已收=-1), receivable(单据号=''),
                       dict(ledger(), expense=1, travel=2), dict(ledger(), cash_target=-6)):
            with self.subTest(record=record):
                self.assertFalse(self.preview(rows([record]))['ok'])
        mismatch = file('预算.csv', '期间,区域,费用预算(万元)\n202601,西,12元')
        self.assertIn('单位', self.preview(mismatch)['errors'][0]['message'])
        self.assertEqual(store.current()['source'], 'demo')

    def test_duplicate_business_keys_across_files_and_periods(self):
        for record in (ledger(), project(), receivable()):
            result = self.preview(rows([record]), rows([record]))
            self.assertFalse(result['ok'])
            self.assertIn('重复', result['errors'][0]['message'])
            self.assertEqual(result['errors'][0]['sheet'], '1:0')
        self.assertTrue(self.preview(rows([ledger(), ledger(period='202610')]))['ok'])
        self.assertFalse(self.preview(rows([project(), project(代表处='华西')]))['ok'])

    def test_issue_locations_and_report_limit(self):
        data = file('bad.csv', '会计期,代表处,收入\n\n' + '\n'.join('202612,华东,错' for _ in range(42)))
        p = self.preview(data)
        self.assertEqual(p['error_count'], 42)
        self.assertEqual(len(p['errors']), 30)
        self.assertEqual((p['errors'][0]['row'], p['errors'][0]['field']), (3, '收入'))
        self.assertEqual(p['sheets'][0]['error_count'], p['error_count'])
        self.assertEqual(p['sheets'][0]['valid'], 0)

    def test_excel_multi_sheet_round_trip_every_field_and_demo_label(self):
        self.assertFalse(self.preview(file('空白模板.xlsx', store.template()))['ok'])
        data = file('案例.xlsx', store.template(True))
        demo = store.snapshot()
        result = self.preview(data)
        self.assertEqual(len(result['sheets']), 3)
        self.assertFalse(self.preview(data, rows([ledger()]))['ok'])
        imported = self.save(data, name=result['name'])
        self.assertEqual(imported['name'], '演示 · 案例.xlsx')
        self.assertEqual(imported['source'], 'import')
        after = store.snapshot()
        for table, keys in ops_io.COLUMNS.items():
            self.assertEqual([[r[k] for k in keys] for r in after[table]], [[r[k] for k in keys] for r in demo[table]])
            self.assertEqual(after[table][-1]['row'], len(after[table]) + 1)
            self.assertEqual(after[table][-1]['sheet'], '案例.xlsx / ' + store.SCHEMA[table]['label'])

    def test_excel_both_epochs_percentage_rich_text_and_source_line(self):
        for epoch in (False, True):
            version = self.save(excel(epoch1904=epoch))
            self.assertEqual(version['counts'], dict(projects=1, ledger=0, receivables=0))
            row, = store.snapshot()['projects']
            self.assertEqual((row['period'], row['plan_date']), ('202611', '2026-12-01'))
            self.assertEqual((row['office'], row['code']), ('华东', '00043'))
            self.assertEqual(row['progress'], 61.8)
            self.assertEqual(row['row'], 7)
            self.assertEqual(row['amount'], 9153120596)
            self.assertIsNone(row['name'])

    def test_formula_cached_value_error_and_fractional_cent_cannot_bind(self):
        for cell in ('<c r="F7"><f>1+1</f><v>2</v></c>', '<c r="F7" t="e"><v>#REF!</v></c>',
                     '<c r="F7"><v>2.005</v></c>'):
            report = self.preview(excel(cell))
            self.assertFalse(report['ok'])
            self.assertEqual(report['errors'][0]['row'], 7)
            self.assertEqual(report['errors'][0]['field'], '项目金额（元）')

    def test_bad_files_are_rejected_cleanly(self):
        bad = [file('book.xlsx', 'not a zip'), file('../book.csv', 'unsafe'), file('old.xls', 'unused'),
               file('data.json', '[{"a":3,"a":4}]'), file('data.json', '[{"field":NaN}]'),
               file('bad.csv', '期,代表处\n"1,2'), dict(name='bad.txt', base64='!%')]
        for data in bad:
            with self.subTest(name=data['name']), self.assertRaises(ValueError):
                self.preview(data)
        with self.assertRaises(ValueError):
            self.preview(*[rows([ledger()])] * 13)
        with patch.dict(store.LIMITS, rows=1), self.assertRaises(ValueError):
            self.preview(rows([ledger(), ledger(period='202610')]))

    def test_local_mapping_is_explicit_header_only_and_requires_recheck(self):
        data = file('战区.csv', '财务归属月,属地战区,已签合同净额\n202611,保密区域,992299')
        decision = dict(table='ledger', fields=dict(period='财务归属月', office='属地战区', orders='已签合同净额'),
                        unit='亿元', token='模型生成的伪令牌')
        with patch.object(local_ai, 'generate', return_value=decision) as run:
            first = self.preview(data)
            run.assert_not_called()
            self.assertFalse(first['ok'])
            sheet = first['sheets'][0]
            result = store.suggest(dict(sheet, uid='私密标识', files=[data]))
            self.assertEqual(result['fields'], decision['fields'])
            self.assertFalse({'unit', 'token'} & set(result))
            prompt, payload, _ = run.call_args.args
            self.assertEqual(set(payload), {'工作表', '原列名', '可用表'})
            text = prompt + json.dumps(payload, ensure_ascii=False)
            for secret in ('保密区域', '992299', data['base64'], '私密标识'):
                self.assertNotIn(secret, text)
            self.assertEqual(store.current()['source'], 'demo')
            self.assertFalse(store._STAGED)
            self.save(data, mapping={sheet['id']: dict(table=result['table'], fields=result['fields'], unit='元')})
            self.assertEqual(run.call_count, 1)
            self.assertEqual(store.snapshot()['ledger'][0]['orders'], 99229900)

    def test_suggestion_rejects_conflicts_fabricated_columns_and_out_of_scope_values(self):
        headers = ['月份', '营收', '替换营收', '支出', '到账额', '同列', '当月毛利率', '全年收入目标', '收款任务(美元)']
        request = dict(name='经营', table='ledger', headers=headers, fields=dict(period='月份', revenue='营收', expense=''))
        output = dict(table='ledger', fields={
            'period': '替换营收', 'office': '营收', 'revenue': '替换营收', 'expense': '支出',
            'orders': '同列', 'order_target': '同列', 'gross_profit': '当月毛利率',
            'revenue_target': '全年收入目标', 'cash_target': '收款任务(美元)', 'cash': '到账额',
            'travel': '不存在的列', 'risk': '支出', '__proto__': '支出'})
        with patch.object(local_ai, 'generate', return_value=output):
            self.assertEqual(store.suggest(request)['fields'], {'cash': '到账额'})
        for result in (dict(output, table='projects'), dict(output, table=[]), {'fields': None}, {}, None):
            with patch.object(local_ai, 'generate', return_value=result):
                r = store.suggest(request)
                self.assertEqual(r['table'], 'ledger')
                self.assertFalse(r['fields'])
                self.assertIn('手动', r['message'])
        with patch.object(local_ai, 'generate') as run:
            for invalid in (dict(request, headers=['重复', '重复']), dict(request, table='skip'),
                            dict(request, fields={'office': '旧列'})):
                with self.assertRaises(ValueError):
                    store.suggest(invalid)
            run.assert_not_called()

    def test_version_switch_is_durable_and_returns_independent_snapshots(self):
        original = store.current()
        a = self.save(rows([ledger('12.01')]), name='版本 A')
        snapshot = store.snapshot()
        snapshot['ledger'][0]['revenue'] = -77
        snapshot['offices'].clear()
        self.assertEqual(store.snapshot()['offices'], ['华东'])
        self.assertEqual(store.snapshot()['ledger'][0]['revenue'], 1201)
        b = self.save(rows([project()]), name='版本 B')
        self.assertEqual(store.snapshot()['ledger'], [])
        self.assertEqual(b['periods_by_table'], dict(projects=['202611'], receivables=[], ledger=[]))
        with self.assertRaises(ValueError):
            store.restore(dict(base=a['revision'], revision=b['revision']))
        self.assertEqual(store.restore(dict(base=b['revision'], revision=a['revision']))['current'], a)
        store._snapshot.cache_clear()
        self.assertEqual(store.snapshot()['ledger'][0]['revenue'], 1201)
        self.assertEqual([v['revision'] for v in store.overview()['versions']],
                         [b['revision'], a['revision'], original['revision']])
        self.assertEqual(store.restore(dict(base=a['revision'], revision=original['revision']))['current'], original)

    def test_preview_is_user_db_version_and_time_bound(self):
        data = rows([ledger()])
        token = self.preview(data, uid='甲')['token']
        with self.assertRaises(ValueError):
            store.commit(dict(token=token, uid='乙'))
        with patch.object(learning, '_DB', self.db.with_name('other.db')), self.assertRaises(ValueError):
            store.commit(dict(token=token, uid='甲'))
        base = store.current()['revision']
        newer = self.save(rows([ledger(25)]))['revision']
        store.restore(dict(base=newer, revision=base))
        with self.assertRaisesRegex(ValueError, '已变更'):
            store.commit(dict(token=token, uid='甲'))
        with patch('app.ops_store.time.monotonic', return_value=1.0):
            stale = self.preview(data)['token']
        with patch('app.ops_store.time.monotonic', return_value=902.0), self.assertRaises(ValueError):
            store.commit(dict(token=stale))
        self.assertEqual(len(store.overview()['versions']), 2)

    def test_concurrent_commits_have_one_winner_and_no_partial_rows(self):
        tokens = [self.preview(rows([ledger(i)]))['token'] for i in range(8)]

        def publish(token):
            try:
                store.commit(dict(token=token))
                return True
            except ValueError:
                return False
        with ThreadPoolExecutor(max_workers=8) as pool:
            self.assertEqual(sum(pool.map(publish, tokens)), 1)
        with learning._db() as cx:
            self.assertEqual(cx.execute('SELECT count(*) FROM ops_versions').fetchone()[0], 1)
            self.assertEqual(cx.execute('SELECT count(*) FROM ops_ledger').fetchone()[0], 1)

    def test_database_failure_rolls_back_all_three_tables(self):
        batch = rows(dict(ledger=[ledger()], projects=[project()], receivables=[receivable()]))
        preview = self.preview(batch)
        with learning._db(True) as cx:
            cx.execute("CREATE TRIGGER broken BEFORE INSERT ON ops_receivables BEGIN SELECT RAISE(ABORT,'test'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            store.commit(dict(token=preview['token']))
        self.assertEqual(store.current()['source'], 'demo')
        with learning._db() as cx:
            for table in ('ops_versions', 'ops_ledger', 'ops_projects', 'ops_receivables'):
                self.assertEqual(cx.execute(f'SELECT count(*) FROM {table}').fetchone()[0], 0)

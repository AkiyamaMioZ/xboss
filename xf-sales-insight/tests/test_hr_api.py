"""Local-only HR contracts and data boundaries. Never open the user's data store."""
import base64
from collections import Counter, OrderedDict
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from zipfile import ZipFile

from app import analytics, hr_api, hr_profiles, hr_store, learning, partner_api


def upload(name, content):
    raw = content if isinstance(content, bytes) else content.encode('utf-8')
    return dict(name=name, base64=base64.b64encode(raw).decode())


SIMPLE = '工号,姓名,部门,岗位\n0001,甲,客户部,顾问\n0002,乙,客户部,经理\n'


class HR(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(TemporaryDirectory())
        self.enterContext(patch.object(learning, '_DB', Path(folder) / 'isolated.db'))
        self.enterContext(patch.object(hr_store, '_STAGED', OrderedDict()))
        self.enterContext(patch.object(hr_store, '_CACHE', OrderedDict()))
        self.enterContext(patch.object(partner_api, '_LATEST', None))
        self.enterContext(patch.object(analytics, '_data', return_value=None))
        self.enterContext(patch.dict('os.environ', XBOSS_SALES_CSV='', XBOSS_MODEL=''))
        learning.init(learning._DB)
        self.uid = 'hr-unit-test'

    def get(self, path, **query):
        q = {k: v if isinstance(v, list) else [str(v)] for k, v in query.items()}
        return hr_api.dispatch('GET', path, q, {}, self.uid)

    def post(self, path, **body):
        return hr_api.dispatch('POST', path, {}, body, self.uid)

    def preview(self, *files):
        return self.post('preview', files=list(files) or [upload('人员.csv', SIMPLE)], as_of='2026-02-28')

    def commit(self, preview):
        self.assertTrue(preview['ok'], preview['errors'])
        return self.post('commit', token=preview['token'], base=preview['base'])

    def save(self, path, **body):
        return self.post(path, base=self.get('sources')['base'], **body)

    def test_personal_sales_expenses_and_crm_backfill_by_employee_month(self):
        staff = ('工号,姓名,部门,岗位,个人年度目标,个人累计产出,产出口径,销售额（万元）\n'
                 '0001,甲,客户部,顾问,200,100,回款额,33.12\n'
                 '0002,甲,客户部,顾问,190,110,回款额,\n'
                 '0003,乙,客户部,客户经理,180,120,签单额,\n')
        monthly = '工号,月份,客户拜访次数,报销金额（万元）\n0001,202601,0,0.01\n0001,202602,,0.05\n'
        self.commit(self.preview(upload('人员.csv', staff), upload('月度记录.csv', monthly)))
        with learning._db(True) as cx:
            for workspace, day, channel in [('local','2026-01-02','现场拜访'),('local','2026-02-02','现场拜访'),
                                            ('local','2026-02-04','电话沟通'),('demo','2026-02-02','现场拜访'),
                                            ('local','2026-03-02','现场拜访')]:
                r = cx.execute("INSERT INTO crm_visits VALUES(NULL,?,'c:123',?,?,'甲','交流','')", (workspace,day,channel))
                cx.execute("INSERT INTO crm_links VALUES(?,'0001','')", (r.lastrowid,))
        people = {p['emp_id']:p for p in self.get('personal')['rows']}
        self.assertEqual(people['0001']['sales'], 33.12)
        self.assertEqual(people['0001']['target'], 200)
        self.assertEqual(people['0001']['expense'], .06)
        self.assertEqual(people['0001']['visits'], 1)
        self.assertEqual([r['source'] for r in people['0001']['details']], ['月报','CRM'])
        self.assertIsNone(people['0002']['sales'])
        self.assertIsNone(people['0002']['visits'])
        self.assertEqual(people['0003']['sales'], 120)

    def test_department_drill_is_scoped_and_has_no_personal_data_in_summary(self):
        departments = self.get('productivity', view='dept')
        self.assertEqual(sum(r['count'] for r in departments['rows']), 443)
        self.assertNotIn('emp_id', str(departments))
        self.assertNotIn('H0001', str(departments))
        for row in departments['rows']:
            people = self.get('productivity', view='person', bg=row['bg'], dept=row['dept'])['rows']
            self.assertEqual(row['count'], len(people))
            self.assertEqual(row['met'], sum(p['attain'] is not None and p['attain'] >= 1 for p in people))
            self.assertEqual(row['accountable'], sum(not p['excluded'] for p in people))
            self.assertTrue(all('labor' not in p and 'salary' not in p for p in people))
        scoped = self.get('productivity', view='dept', line='渠道业务部')['rows']
        self.assertEqual([r['dept'] for r in scoped], ['生态合作部'])
        self.assertEqual(self.get('productivity', view='person', dept='未列部门')['rows'], [])

    def test_department_revenue_and_personal_goals_use_distinct_denominators(self):
        text = ('工号,姓名,部门,岗位,入职日期,产出口径,个人年度目标,个人累计产出,累计收入\n'
                '001,甲,业务部,经理,2026-01-01,签单,120,30,90\n'
                '002,乙,业务部,专员,2026-02-01,回款,240,10,90')
        self.commit(self.preview(upload('在岗.csv', text)))
        row = self.get('productivity')['rows'][0]
        self.assertEqual((row['annual'], row['revenue'], row['met']), (360, 90, 1))
        self.assertEqual({p['metric']:p['annual'] for p in row['parts']}, {'签单':180, '回款':120})
        person = self.get('productivity', view='person')['rows'][1]
        self.assertEqual((person['months'],person['progress_target'],person['attain']), (1,40,.25))
        self.save('edit', scope='person', key='002', field='output_ytd', value=50)
        self.assertEqual(self.get('productivity')['rows'][0]['met'], 2)

    def test_shared_line_is_not_allocated_to_departments_and_missing_is_not_zero(self):
        text = ('工号,姓名,部门,岗位,BP线,累计收入,个人累计产出,个人年度目标\n'
                '001,甲,东部,顾问,共同业务,100,,120\n'
                '002,乙,西部,顾问,共同业务,100,0,120')
        self.commit(self.preview(upload('在岗.csv', text)))
        rows = self.get('productivity', dept='东部')['rows']
        self.assertTrue(rows[0]['shared'])
        self.assertIsNone(rows[0]['annual'])
        self.assertIsNone(rows[0]['parts'][0]['annual'])
        self.assertEqual(rows[0]['comparable'], 0)
        self.assertEqual(self.get('productivity', view='person', dept='西部')['rows'][0]['attain'], 0)

    def test_demo_reconciles_to_fictional_sales_by_line_and_period(self):
        self.assertEqual(self.get('meta')['source'], 'demo')
        kpi = self.get('kpi')
        self.assertEqual((kpi['cnt'], kpi['formal'], kpi['partners']), (443, 394, 49))
        sales = Counter()
        for row in analytics._demo():
            if '202601' <= row[0] <= '202611':
                sales[row[4]] += row[-1]
        lines = self.get('plan')['lines']
        self.assertEqual(len(lines), 6)
        for line in lines:
            with self.subTest(line=line['line']):
                revenue = sales[line['line']]
                self.assertEqual(round(line['actual_rev'] * 1e6), revenue)
                self.assertAlmostEqual(line['attain'], line['actual_rev'] / (line['target_rev'] * 11 / 12), 7)
                scoped = self.get('kpi', bp_line=line['line'])
                self.assertEqual(scoped['formal'], line['formal'])
                self.assertEqual(scoped['partners'], line['partners'])
        for bg in self.get('meta')['options']['bg']:
            self.assertEqual(int(self.get('cockpit', bg=bg)['kpis'][0]['value']), self.get('kpi', bg=bg)['cnt'])

    def test_grouped_counts_drill_and_validation(self):
        rows = self.get('agg', dims='position,dept', emp_type='正式')['rows']
        self.assertEqual(sum(r['cnt'] for r in rows), self.get('kpi')['formal'])
        for row in rows[:3]:
            detail = self.get('people', dept=row['dept'], position=row['position'], emp_type='正式')
            self.assertEqual(len(detail['rows']), row['cnt'])
        self.assertEqual(self.get('kpi', dept='无此部门')['cnt'], 0)
        for key in ['emp_id', 'dept,dept', 'dept,role,bg,division,grade', 'salary', '']:
            with self.assertRaises(ValueError):
                self.get('agg', dims=key)
        with self.assertRaises(LookupError):
            self.get('portrait', emp='无此工号')
        with self.assertRaises(LookupError):
            self.get('不存在')

    def test_summary_nonidentifying_links_and_real_chart_points(self):
        info = hr_api.summary()
        self.assertEqual({i['id'] for i in info['items']}, {
            'hr_plan', 'hr_efficiency', 'hr_headcount', 'hr_review', 'hr_appointments'})
        encoded = json.dumps(info, ensure_ascii=False)
        for excluded in ('H0001', '杜娜', 'emp_id', 'partner_work', 'salary', 'labor', 'mgr_id'):
            self.assertNotIn(excluded, encoded)
        for item in info['items']:
            self.assertTrue(item['available'])
            self.assertIn(item['severity'], ('good', 'risk', 'watch'))
            self.assertTrue(item['action'] and item['note'] and len(item['evidence']) >= 2)
            self.assertTrue(0 < len(item['chart']['points']) <= 8)
            for point in item['chart']['points']:
                parts = urlsplit(point['href'])
                self.assertFalse(parts.scheme or parts.netloc)
                q = parse_qs(parts.query)
                if item['id'] == 'hr_plan':
                    line = self.get('plan', **q)['detail']['stats']
                    self.assertEqual(point['value'], round(line['attain'] * 100, 1))
                if item['id'] == 'hr_headcount':
                    self.assertEqual(point['value'], self.get('kpi', **q)['cnt'])

    def test_demo_directory_manager_backup_and_partner_link(self):
        contacts = hr_api.contacts()
        member = contacts['people'][0]
        self.assertEqual([member[k] for k in ('emp_id','name','manager_id','head_id')], ['H0001','杜娜','H0013','H0015'])
        self.assertNotIn('potential', member)
        portrait = self.get('portrait', emp='H0001')
        self.assertEqual(portrait['manager']['emp_id'], member['manager_id'])
        self.assertEqual(len(portrait['dims']), 6)
        self.assertGreater(len(portrait['partner_work']['owned']), 0)
        self.assertTrue(any(a.get('source') == '伙伴经营' for a in portrait['actions']))
        lead = self.get('portrait', emp=member['manager_id'])['team_info']
        self.assertEqual(lead['successors']['ready'][0]['emp_id'], 'H0001')
        self.assertEqual(lead['successors']['soon'][0]['emp_id'], 'H0003')
        self.assertEqual(lead['direct'], lead['pending'] + sum(lead['tiers'].values()))
        self.assertEqual(len(self.get('directory')['rows']), len(contacts['people']))

    def test_seven_sheet_round_trip_keeps_fictional_marker_and_aggregates(self):
        for demo in ('0', '1'):
            book = self.get('template.xlsx', demo=demo)
            with ZipFile(BytesIO(book)) as archive:
                self.assertIsNone(archive.testzip())
                self.assertEqual(len([path for path in archive.namelist() if path.startswith('xl/worksheets/')]), 7)
                self.assertIn(b'frozen', archive.read('xl/worksheets/sheet1.xml'))
            if demo == '0':
                self.assertFalse(self.preview(upload('空白.xlsx', book))['ok'])
        old = self.get('efficiency')['kpis']
        old_trend = self.get('plan', sel='网络业务部')['detail']['trend']
        preview = self.post('preview', files=[upload('演示.xlsx', book)])
        self.assertEqual(self.commit(preview)['current']['source'], 'demo')
        self.assertEqual(self.get('efficiency')['kpis'], old)
        self.assertEqual(self.get('plan', sel='网络业务部')['detail']['trend'], old_trend)
        self.assertTrue(self.get('portrait', emp='H0001')['training']['recent'])
        self.assertTrue(self.get('portrait', emp='H0001')['actions'])
        csv = self.get('template.csv', demo='1')
        mixed = self.post('preview', files=[upload('示例.csv', csv), upload('另一批.csv', SIMPLE)])
        self.assertFalse(mixed['ok'])
        self.assertIn('混合', str(mixed['errors']))
        self.assertEqual(self.get('template.csv').decode('utf-8-sig').count('\n'), 1)

    def test_preview_aliases_privacy_and_no_cross_source_links(self):
        raw = ('员工编号,员工姓名,组织名称,职位,人员类型,工资,身份证号,职级,学历,年龄,上级工号,基准日\n'
               'H0001,匿名甲,一部,伙伴经理,正式,41573.23,秘密证件号,21,博士,46,0002,2026-02-28\n'
               '0002,匿名乙,一部,主管,正式,,,,,,,2026-02-28\n'
               '0003,匿名丙,二部,销售,合作,,,,,,,2026-02-28\n')
        preview = self.preview(upload('组织.csv', raw))
        self.assertEqual(preview['count'], 3)
        self.assertEqual(preview['rows'][1][0], '0002')
        self.assertTrue(preview['warnings'])
        self.assertEqual(self.get('kpi')['cnt'], 443)
        self.assertEqual(self.commit(preview)['current']['source'], 'import')
        p = self.get('portrait', emp='H0001')
        self.assertIsNone(p['partner_work'])
        self.assertIsNone(p['box'])
        self.assertIsNone(p['composite'])
        self.assertIsNone(p['potential'])
        self.assertIsNone(p['goal']['output'])
        self.assertTrue(all(d['score'] is None for d in p['dims']))
        self.assertEqual(p['manager']['emp_id'], '0002')
        self.assertEqual(p['career'], [])
        self.assertEqual(p['actions'], [])
        self.assertEqual(self.get('directory')['total'], 2)
        self.assertTrue(self.get('portrait', emp='0003')['partner'])
        self.assertIsNone(self.get('efficiency')['kpis']['roi'])
        self.assertEqual(self.get('plan')['detail'], None)
        self.assertFalse(any('chart' in item for item in hr_api.summary()['items']))
        self.assertEqual([q['id'] for q in hr_api.summary()['items'] if q['available']], ['hr_headcount'])
        self.assertEqual(self.get('kpi')['n_grade'], 1)
        with learning._db() as cx:
            payload = str([row[0] for row in cx.execute('SELECT record FROM hr_people')])
        for confidential in ('41573.23', '秘密证件号'):
            self.assertNotIn(confidential, payload + str(preview))

    def test_multiple_files_and_monthly_financial_reconciliation(self):
        master = '工号\t姓名\t部门\t岗位\t个人年度目标（元）\t入职日期\t本期绩效\t潜力分\n'
        master += ''.join(f'{i:03}\t示例{i}\t甲部\t顾问\t1200000\t2025-01-01\tB+\t73\n' for i in range(1,7))
        records = [dict(emp_id=f'{i:03}', name=f'示例{i}', dept='甲部', position='顾问',
                        month=f'20260{m}', output=10, expense='0.25', attendance='98%', visits=5, opportunities=1)
                   for i in range(1,7) for m in (1,2)]
        aux = {
            '计划': [dict(业务线='甲部', 年度收入目标=960, 编制预算=6, **{'1月收入':72,'2月收入':88})],
            '岗位预期': [dict(业务线='甲部', 岗位='顾问', 岗位预期=120, 岗位人力成本=30)],
            '工作': records,
            '任务': [dict(工号='001', 关键动作='资料核对', 截止日期='2026/02/01', 动作状态='进行中')],
            '履历': [dict(工号='001', 事项='轮岗', 日期='2025/12/01')],
            '培训': [dict(工号='001', 课程名称='客户沟通', 日期='2026-02-15', 是否通过='是', 学时=8)]}
        preview = self.preview(upload('主表.tsv', master), upload('附加.json', json.dumps(aux, ensure_ascii=False)))
        self.commit(preview)
        plan = self.get('plan', sel='甲部')['detail']
        self.assertEqual([m['cum'] for m in plan['trend']], [72,160])
        self.assertEqual(plan['stats']['attain'], 1)
        self.assertEqual(len(plan['late_actions']), 1)
        person = self.get('portrait', emp='001')
        self.assertEqual(person['training']['hours'], 8)
        self.assertEqual(person['training']['certs'], ['客户沟通'])
        self.assertEqual(person['career'][0]['event'], '轮岗')
        self.assertEqual(person['attendance']['rate'], .98)
        self.assertEqual(person['box']['no'], 9)
        self.assertEqual(person['goal']['target'], 120)
        self.assertEqual(person['goal']['output'], 20)
        self.assertIsNone(person['composite'])
        self.assertTrue(all(s['peer'] is None for d in person['dims'] for s in d['subs']))
        job = self.get('efficiency')['rows'][0]
        self.assertEqual((job['expense'],job['labor'],job['output'],job['attain']), (3,30,120,1))
        self.assertAlmostEqual(job['roi'], 120/33)

    def test_reject_invalid_batches_without_changing_the_snapshot(self):
        base = self.get('sources')['base']
        cases = [
            ('重复', SIMPLE + '0001,丙,其他,顾问\n'),
            ('表头存在重复', '工号,姓名,部门,岗位,职位\n001,某人,一部,经理,顾问'),
            ('潜力分', '工号,姓名,部门,岗位,潜力分\n001,某人,一部,经理,102'),
            ('循环', '工号,姓名,部门,岗位,上级工号\n001,某人,一部,经理,002\n002,同事,一部,经理,001'),
            ('有不同取值', '工号,姓名,部门,岗位,编制\n001,某人,一部,经理,2\n002,同事,一部,经理,3'),
            ('基准日', '工号,姓名,部门,岗位,基准日\n001,某人,一部,经理,2026-01-01'),
            ('入职日期晚于', '工号,姓名,部门,岗位,入职日期\n001,某人,一部,经理,2026-05-20'),
            ('汇总', '工号,姓名,部门,岗位\n001,某人,合计,顾问'),
            ('人员类型与角色', '工号,姓名,部门,岗位,角色,人员类型\n001,某人,一部,经理,干部,合作'),
            ('精确', '工号,姓名,部门,岗位,个人目标\n001,某人,一部,经理,0.0000001'),
        ]
        for word, raw in cases:
            with self.subTest(word=word):
                p = self.preview(upload('校验.csv', raw))
                self.assertFalse(p['ok'])
                self.assertFalse(p['token'])
                self.assertIn(word, str(p['errors']))
        for word, raw in [
            ('不足 5 人', '业务线,岗位,岗位人力成本\n客户部,顾问,12345'),
            ('不在本批', '工号,月份,出勤率\n9999,202601,100%'),
            ('快照月份', '工号,月份,出勤率\n0001,202605,100%'),
            ('百分号', '工号,月份,出勤率\n0001,202602,0.98'),
            ('收入不一致', '业务线,累计收入,1月收入,2月收入\n客户部,18,10,9'),
        ]:
            with self.subTest(word=word):
                preview = self.preview(upload('有效.csv', SIMPLE), upload('校验.csv', raw))
                self.assertFalse(preview['ok'])
                self.assertIn(word,str(preview['errors']))
        self.assertEqual(self.get('sources')['base'], base)

    def test_preview_token_bound_to_actor_database_and_generation(self):
        p = self.preview()
        self.uid = 'other'
        with self.assertRaisesRegex(ValueError, '过期'):
            self.commit(p)
        self.uid = 'hr-unit-test'
        with patch.object(learning, '_DB', learning._DB.with_name('other.db')):
            learning.init(learning._DB)
            with self.assertRaisesRegex(ValueError, '过期'):
                self.commit(p)
        with self.assertRaisesRegex(ValueError, '预览时'):
            self.post('commit',token=p['token'],base='wrong')
        self.save('edit',scope='line',key='网络业务部',field='hc_plan',value=83)
        with self.assertRaisesRegex(ValueError, '变更'):
            self.commit(p)
        fresh = self.preview()
        self.commit(fresh)
        with self.assertRaisesRegex(ValueError, '过期'):
            self.commit(fresh)
        later = self.preview()
        with patch('app.hr_store.time.monotonic',return_value=10**15):
            with self.assertRaisesRegex(ValueError, '过期'):
                self.commit(later)

    def test_source_restore_preserves_edits_and_invalidates_summary_links(self):
        before = self.get('sources')
        old = hr_api.summary()['revision']
        self.save('edit',scope='line',key='网络业务部',field='actual_rev',value=500001)
        second = hr_api.summary()
        self.assertNotEqual(old, second['revision'])
        self.assertEqual(hr_api.contacts()['revision'], second['revision'])
        self.assertNotEqual(parse_qs(urlsplit(second['items'][0]['href']).query)['sel'], ['网络业务部'])
        custom = self.commit(self.preview())['current']
        self.assertEqual(self.get('edits')['rows'], [])
        self.save('edit',scope='person',key='0001',field='target',value=712.25)
        self.save('restore',revision=before['current']['revision'])
        self.assertNotEqual(hr_api.summary()['revision'], second['revision'])
        self.assertEqual(self.get('plan',sel='网络业务部')['detail']['stats']['actual_rev'],500001)
        self.save('restore',revision=custom['revision'])
        self.assertEqual(self.get('portrait',emp='0001')['goal']['target'],712.25)
        with self.assertRaisesRegex(ValueError,'不存在'):
            self.save('restore',revision='fake')

    def test_editor_validation_all_or_nothing_and_conflicts(self):
        self.commit(self.preview())
        rows = [dict(key='0001',field='target',value=120), dict(key='0002',field='output_ytd',value=0)]
        wrong = rows + [dict(key='0003',field='target',value=20)]
        preview = self.post('import',scope='person',rows=wrong,dry_run=True)
        self.assertEqual(preview['counts']['error'], 1)
        self.assertEqual(self.get('edits')['rows'], [])
        for invalid in (wrong, rows + [rows[0]], [dict(rows[0], value=-2)], [dict(rows[0],value=True)]):
            with self.assertRaisesRegex(ValueError,'未写入'):
                self.save('import',scope='person',rows=invalid)
            self.assertFalse(self.get('edits')['rows'])
        with self.assertRaisesRegex(ValueError,'变更'):
            self.post('import',scope='person',rows=rows)
        with self.assertRaisesRegex(ValueError,'确认'):
            self.post('import',scope='person',rows=rows,base=preview['base'])
        valid = self.post('import',scope='person',rows=rows,dry_run=True)
        with self.assertRaisesRegex(ValueError,'确认'):
            self.post('import',scope='person',rows=rows[:1],base=valid['base'],confirmation=valid['confirmation'])
        self.assertFalse(self.get('edits')['rows'])
        result = self.post('import',scope='person',rows=rows,base=valid['base'],confirmation=valid['confirmation'])
        with self.assertRaisesRegex(ValueError,'变更'):
            self.post('import',scope='person',rows=rows,base=preview['base'])
        self.assertEqual(result['counts']['changed'], 2)
        self.save('edit',scope='person',key='0001',field='target',value=240)
        reverted = self.save('undo',batch=result['batch'])
        self.assertEqual(reverted['count'],1)
        self.assertEqual(self.get('portrait',emp='0001')['goal']['target'],240)
        self.assertIsNone(self.get('portrait',emp='0002')['goal']['output'])
        with self.assertRaisesRegex(ValueError,'失效'):
            self.save('undo',batch=result['batch'])
        current = self.get('edits',key='0001')['rows'][0]
        self.save('undo',id=current['id'])
        self.assertEqual(self.get('portrait',emp='0001')['goal']['target'],120)
        self.save('edit',scope='person',key='0001',field='target',value=None)
        self.assertIsNone(self.get('portrait',emp='0001')['goal']['target'])

    def test_concurrent_edits_have_one_winner(self):
        self.commit(self.preview())
        base = self.get('sources')['base']
        def update(value):
            try:
                self.post('edit',base=base,scope='line',key='客户部',field='hc_plan',value=value)
                return 'saved'
            except ValueError as exc:
                return str(exc)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(update,[8,9]))
        self.assertEqual(results.count('saved'),1)
        self.assertIn('已变更',' '.join(results))
        self.assertEqual(len(self.get('edits')['rows']),1)

    def test_allocation_exact_cent_balanced_and_reversible(self):
        def current():
            return next(r for r in self.get('efficiency')['rows'] if r['position']=='客户经理')
        initial = current()
        lines = [r['line'] for r in initial['lines']]
        body = dict(position='客户经理',lines=lines,scope='output',field='output_ytd',value=11737.001237)
        changed = self.save('edit',**body)
        self.assertEqual(current()['output'],body['value'])
        self.assertEqual(changed['counts']['changed'],len(lines))
        self.save('undo',batch=changed['batch'])
        self.assertEqual(current()['output'],initial['output'])
        self.save('edit',**dict(body,scope='expect',field='expected_per_head',value=288.5))
        self.assertAlmostEqual(current()['expected'],288.5,places=5)
        with self.assertRaises(ValueError):
            self.save('edit',**dict(body,lines=[lines[0],lines[0]]))

    def test_mixed_metrics_are_never_added_or_silently_relabelled(self):
        raw = '工号,姓名,部门,岗位,产出口径,个人累计产出\n01,甲,一部,顾问,签单,15\n02,乙,二部,顾问,回款,10'
        self.commit(self.preview(upload('人员.txt', raw)))
        row = self.get('efficiency')['rows'][0]
        self.assertTrue(row['mixed'])
        self.assertIsNone(row['output'])
        self.assertEqual(self.get('efficiency',line='二部')['rows'][0]['output'],10)
        with self.assertRaises(ValueError):
            self.save('edit',scope='output',field='output_ytd',lines=['一部','二部'],position='顾问',value=27)

    def test_issue_progress_and_reversal_do_not_change_financial_data(self):
        initial = self.get('cockpit')
        issue = initial['issues'][0]
        for stage in initial['stages'][1:] + [initial['closed']]:
            self.save('edit',scope='issue',key=issue['id'],field='stage',value=stage)
            self.assertEqual(next(i for i in self.get('cockpit')['issues'] if i['id']==issue['id'])['stage'],stage)
        latest = self.get('edits',scope='issue')['rows'][0]
        self.save('undo',id=latest['id'])
        self.assertEqual(self.get('cockpit')['issues'][0]['stage'],initial['stages'][-1])
        self.assertEqual(self.get('cockpit')['kpis'],initial['kpis'])

    def test_nine_box_uses_recorded_performance_and_potential_only(self):
        person = dict(emp_type='正式',perf='A',perf_prev='B',perf_old=None,potential=70)
        score, box = hr_profiles.assessment(person)
        self.assertAlmostEqual(score,(100+50*.7)/1.7)
        self.assertEqual(box['no'],9)
        changed = dict(person,grade=21,tenure=12,edu='博士',age=55,work_years=30)
        self.assertEqual(hr_profiles.assessment(changed), (score,box))
        self.assertIsNone(hr_profiles.assessment(dict(person,potential=None))[1])
        self.assertIsNone(hr_profiles.assessment(dict(person,emp_type='合作'))[1])
        self.assertIsNone(hr_profiles.assessment(dict(person,perf=None,perf_prev=None))[1])
        self.assertEqual(hr_profiles.assessment(dict(person,perf='D',perf_prev=None,potential=0))[1]['no'],1)


if __name__ == '__main__':
    unittest.main()

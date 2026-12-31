"""Local integration tests, using a disposable learning DB and fictional records."""
import base64
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
import csv
from io import BytesIO
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from zipfile import ZipFile

from app import analytics, hr_api, hr_store, learning, partner_actions, partner_api, partner_io, partner_store


def upload(name, data):
    raw = data if isinstance(data, bytes) else data.encode()
    return dict(name=name, base64=base64.b64encode(raw).decode())


def contract_sheet(*records):
    return upload('合同渠道.csv', '伙伴编码,合同号\n' + '\n'.join(','.join(r) for r in records))


MAP = ('伙伴编码,伙伴名称,负责人,负责人工号,排名,类别,认证级别,接口人,职务,高层拜访,业务对标\n'
       '011,四时科技,甲,0001,2,医疗,金牌,顾叶,销售经理,2026年1月3日 拜访总经理王林,1月12日 对标年度目标\n'
       '012,清远集成,乙,0012,7,水利,银牌,高原,总监,,未写日期的规划\n')
OWNERS = '工号,姓名,部门,岗位\n0001,甲,生态部,伙伴经理\n0002,乙,生态部,主管\n'


class Partner(unittest.TestCase):
    def setUp(self):
        self.folder = Path(self.enterContext(TemporaryDirectory()))
        db = self.folder / 'private.sqlite'
        self.enterContext(patch.object(learning, '_DB', db))
        self.enterContext(patch.dict(os.environ, XBOSS_MODEL='', XBOSS_SALES_CSV='', XBOSS_LEARNING_DB=str(db)))
        for store in (partner_store, hr_store):
            for attr in ('_STAGED', '_CACHE'):
                self.enterContext(patch.object(store, attr, OrderedDict()))
        self.enterContext(patch.object(partner_api, '_LATEST', None))
        learning.init(db)

    def get(self, path, **params):
        query = {k: v if isinstance(v, list) else [str(v)] for k, v in params.items()}
        return partner_api.dispatch('GET', path, query, {}, params.get('uid', 'one'))

    def post(self, path, uid='one', **body):
        return partner_api.dispatch('POST', path, {}, body, uid)

    def preview(self, *files, **kwargs):
        return self.post('preview', files=list(files) or [upload('地图.csv', MAP)], **kwargs)

    def commit(self, pending, uid='one'):
        self.assertTrue(pending['ok'], pending['errors'])
        checks = [g['check'] for g in pending['review']['groups'] if g['check']]
        return self.post('commit', token=pending['token'], base=pending['base'], uid=uid, checks=checks, reason='测试换版')

    def hr_import(self, text=OWNERS):
        prev = hr_api.dispatch('POST', 'preview', {}, dict(files=[upload('人员.csv', text)], as_of='2026-02-28'), 'one')
        self.assertTrue(prev['ok'], prev['errors'])
        checks = [g['check'] for g in prev['review']['groups'] if g['check']]
        return hr_api.dispatch('POST', 'commit', {}, dict(token=prev['token'], base=prev['base'],
                                                         checks=checks, reason='测试人员切换'), 'one')

    def sales(self, *rows):
        path = self.folder / 'contracts.csv'
        with path.open('w', encoding='utf-8-sig', newline='') as stream:
            out = csv.writer(stream)
            out.writerow(analytics.LABELS.values())
            for period, no, yuan in rows:
                out.writerow([period, no, '东区', '测试 BG', '一部', '计算', '服务器', '医疗', '医院', 'C0009', '甲医院',
                              '设备升级', '服务', yuan])
        os.environ['XBOSS_SALES_CSV'] = str(path)

    def test_directory_links_only_by_employee_code_and_same_source(self):
        data = ('伙伴编码,伙伴名称,负责人,负责人工号\n'
                '011,四时科技,甲,0001\n011,四时科技,乙,0002\n'
                '012,清远集成,甲,0012\n013,青和,甲,\n014,青叶,,\n')
        self.commit(self.preview(upload('地图.csv', data)))
        self.assertFalse(any(o['matched'] for p in self.get('directory')['rows'] for o in p['owners']))
        self.hr_import()
        by_code = {p['code']: p['owners'] for p in self.get('directory')['rows']}
        self.assertEqual({o['code'] for o in by_code['011'] if o['matched']}, {'0001', '0002'})
        self.assertEqual({o['dept'] for o in by_code['011']}, {'生态部'})
        self.assertEqual(by_code['012'][0]['code'], '0012')
        for code in ('012', '013'):
            self.assertFalse(by_code[code][0]['matched'])
            self.assertEqual(by_code[code][0]['dept'], '')
        self.assertEqual(by_code['014'], [])

    def test_demo_map_sheet_groups_and_contract_accounting(self):
        meta = self.get('meta')
        self.assertEqual((meta['source'], meta['count'], meta['as_of']), ('demo', 265, '2026-11-30'))
        view = self.get('map')
        self.assertEqual(sum(len(self.get('map', sheet=s)['rows']) for s in view['sheets']), 464)
        self.assertEqual((len(view['opps']), len(view['templates']), len(view['design'])), (6, 1, 24))
        cockpit = self.get('cockpit')
        self.assertEqual([r['count'] for r in cockpit['radar']['rings']], [44, 126, 84, 11])
        self.assertEqual(sum(r['count'] for r in cockpit['radar']['sectors']), meta['count'])
        rows = self.get('relations')['rows']
        self.assertEqual(len(rows), meta['count'])
        self.assertEqual(len(self.get('relations', pool='战核')['rows']), 44)
        self.assertEqual(sum(sum(r['ytd'].values()) for r in rows),
                         sum(sum(r['cells']) for r in cockpit['matrix']['rows']))
        data = partner_io.demo()[0]
        nos = {r['contract'] for r in data['deals']}
        self.assertEqual(len(nos), len(data['deals']))
        expected = [r[-1] for r in analytics._demo() if '202601' <= r[0] <= '202611' and r[1] in nos]
        business = self.get('business')
        sync = business['sync']
        self.assertEqual((len(expected), sum(expected)), (1008, 456068558700))
        self.assertEqual(sync['partner_n'], len(expected))
        self.assertEqual(round(sync['partner_ytd'] * 100), sum(expected))
        self.assertEqual(sum(t['ytd'] for t in business['tiers']), sync['partner_ytd'])
        self.assertEqual(sync['partner_ytd'] + sync['direct_ytd'], sync['bg_ytd'])
        self.assertEqual(sum(t['partners'] for t in business['tiers']), 265)
        self.assertEqual(len(business['resources']), 124)
        self.assertEqual(cockpit['kpis'][3]['value'], '45.61')
        self.assertGreater(sum(t['supply_ytd'] or 0 for t in business['tiers']), 0)

    def test_summary_question_charts_reproduce_details_and_no_names(self):
        s = partner_api.summary()
        self.assertEqual(len(s['items']), 8)
        encoded = json.dumps(s, ensure_ascii=False)
        for secret in ('杜娜', 'H0001', '顾叶', 'emp_id', 'phone', self.folder.name):
            self.assertNotIn(secret, encoded)
        for item in s['items']:
            self.assertRegex(item['id'], r'^partner_[a-z_]+$')
            self.assertTrue(item['href'].startswith('pt-'))
            self.assertGreaterEqual(len(item['evidence']), 2)
            self.assertIn(item['severity'], ['risk', 'watch', 'good'])
            self.assertTrue(1 <= len(item['chart']['points']) <= 8)
            for point in item['chart']['points']:
                path = urlsplit(point['href'])
                query = parse_qs(path.query)
                name = lambda k: query.get(k, [''])[0]
                self.assertEqual(path.path, 'pt-cockpit.html')
                sheet = name('sheet')
                detail = self.get('evidence', **query)
                if sheet == 'relation':
                    result = len(self.get('relations', **query)['rows'])
                elif sheet == 'people':
                    result = sum(c['status'] != '已离任' and c['level'] == '高层'
                                 and (not c['last'] if name('contact') == 'absent' else (c['days'] or 0) > 180)
                                 for c in self.get('people')['rows'])
                elif sheet == 'map':
                    result = sum(bool(o.get('pid')) == (name('matched') == '1') for o in self.get('map')['opps'])
                elif sheet == 'watch':
                    result = sum(h['kind'] == name('hit') for h in self.get('watch')['hits'])
                else:
                    self.assertEqual(sheet, 'business')
                    if name('tab') == 'business':
                        result = sum(r['ytd'] or 0 for r in self.get('business')['rows']
                                     if (r['tier'] or '未标注') == name('tier'))
                    else:
                        result = sum(r['quad'] == name('quad') for r in self.get('business')['resources'])
                self.assertEqual(result, point['value'], point['href'])
                reproduced = (sum(row[2] or 0 for row in detail['rows']) if name('tab') == 'business'
                              else len(detail['rows']))
                self.assertEqual(reproduced, point['value'], point['href'])

    def test_no_synthetic_ledgers_on_import_and_source_gating(self):
        prev = self.preview(as_of='2026-02-28')
        self.assertEqual((prev['count'], len(prev['rows']), prev['source']), (2, 2, 'import'))
        self.assertEqual(self.get('sources')['current']['source'], 'demo')
        state = self.commit(prev)
        self.assertEqual(state['current']['count'], 2)
        m = self.get('meta')
        self.assertEqual(m['owners'], [])
        self.assertIsNone(partner_api.person_work('H0001', 'demo'))
        self.assertIsNone(partner_api.person_work('0001', 'import'))
        self.assertEqual(self.get('business')['resources'], [])
        self.assertIsNone(self.get('business')['sync']['partner_ytd'])
        self.assertFalse(self.get('watch')['lists'])
        self.assertFalse(self.get('watch')['events'])
        self.assertEqual(len(self.get('map')['rows']), 2)
        self.assertEqual(len(self.get('relations', unlinked=1)['rows']), 2)
        self.assertNotIn('H0001', json.dumps(self.get('map')))
        no_contacts = partner_api.summary()
        self.hr_import()
        linked = partner_api.summary()
        self.assertEqual(linked['revision'], no_contacts['revision'])
        self.assertNotEqual(linked['dependency'], no_contacts['dependency'])
        self.assertEqual(len(self.get('relations', unlinked=1)['rows']), 1)
        owners = self.get('meta')['owners']
        self.assertEqual([r['emp_id'] for r in owners], ['0001'])
        self.assertIsNone(partner_api.person_work('0002', 'import'))  # display name coincides with 0012
        w = partner_api.person_work('0001', 'import')
        self.assertEqual(w['owned'][0]['name'], '四时科技')
        self.assertIn('active_levels', w['owned'][0])
        portrait = hr_api.dispatch('GET', 'portrait', {'emp': ['0001']}, {}, 'one')
        self.assertEqual(portrait['partner_work']['owned'], w['owned'])
        self.assertNotIn('phone', self.get('people')['rows'][0])

    def test_explicit_action_participants_are_never_reassigned_after_hr_switch(self):
        self.hr_import(OWNERS + '0101,丙,生态部,顾问\n2026,丁,生态部,经理\n')
        people = '伙伴编码,伙伴名称,负责人工号,业务对标\nP1,四时科技,0001,2026年1月1日 对标年度目标'
        actions = ('伙伴编码,动作日期,动作类型,动作内容,我方工号\n'
                   'P1,2026-02-01,业务对标,复核目标,0101\nP1,2026-02-02,赋能培训,产品培训,8888')
        self.commit(self.preview(upload('伙伴.csv', people), upload('动作明细.csv', actions), as_of='2026-02-28'))
        def total(emp):
            return partner_api.person_work(emp, 'import')['actions']['ytd']
        self.assertEqual(total('0001'), 1)
        self.assertEqual(total('0101'), 1)
        self.assertIsNone(partner_api.person_work('2026', 'import'))
        record = self.post('parse', text='工号 0101 在 2月3日 拜访四时科技总经理王林')
        self.assertEqual(record['date'], '2026-02-03')
        self.assertEqual([p['emp_id'] for p in record['ours']], ['0101'])
        self.post('save', pid=record['pid'], date=record['date'], text=record['text'], base=record['base'],
                  kind=record['kind'], ours=['0101'], theirs=record['theirs'])
        self.assertEqual(total('0101'), 2)
        self.hr_import()
        self.assertEqual(total('0001'), 1)
        self.assertIsNone(partner_api.person_work('0101', 'import'))
        rows = self.get('profile', pid=record['pid'])['actions']['timeline']
        self.assertEqual(sum(r['unmatched'] for r in rows), 3)
        self.assertEqual(sum(r['implied'] for r in rows), 1)

    def test_contract_linking_cent_precision_partial_period_and_sales_version(self):
        self.sales(('202501', 'S01', '100.08'), ('202601', 'S02', '199.12'), ('202601', 'S03', '-1.10'),
                   ('202601', 'S04', '90.11'), ('202602', 'S05', '300.00'))
        self.assertFalse(self.get('business')['linked'])  # demo map cannot use imported sales
        prev = self.preview(upload('伙伴.csv', MAP),
                            contract_sheet(('011','S01'), ('011','S02'), ('011','S03'), ('012','S05')),
                            as_of='2026-01-31')
        self.commit(prev)
        info = self.get('business')
        self.assertEqual(len(self.get('map')['rows']), 2)
        self.assertEqual((info['sync']['partner_n'], info['sync']['missing']), (2, 1))
        self.assertEqual([(r['contract'],r['partner']) for r in info['unmatched']], [('S05','清远集成')])
        self.assertEqual((info['sync']['partner_ytd'], info['sync']['direct_ytd']), (198.02, 90.11))
        self.assertEqual(info['sync']['bg_ytd'], 288.13)
        row = info['rows'][0]
        self.assertEqual((row['name'], row['ly_ytd']), ('四时科技', 100.08))
        self.assertAlmostEqual(row['yoy'], (198.02-100.08)/100.08)
        profile = self.get('profile', pid=row['pid'])
        self.assertEqual(profile['business']['customers'][0]['amount'], 198.02)
        self.assertEqual(profile['business']['contracts'][0]['url'], 'contract.html?no=S02')
        s = partner_api.summary()
        self.sales(('202601', 'S02', '0.01'))
        self.assertNotEqual(partner_api.summary()['dependency'], s['dependency'])
        self.assertIsNone(self.get('business')['rows'][0]['yoy'])
        self.assertEqual(self.get('business')['sync']['partner_ytd'], .01)
        self.commit(self.preview(upload('地图.csv', MAP), contract_sheet(('011','S02')), as_of='2026-02-01'))
        missing = self.get('business')
        self.assertFalse(missing['sync']['complete'])
        self.assertIsNone(missing['sync']['monthly_partner'][-1])
        self.assertIsNone(missing['rows'][0]['yoy'])
        self.assertEqual(missing['period'], '2026 年已提供 1 个月')

    def test_absent_records_are_not_presented_as_zeroes(self):
        self.commit(self.preview(upload('地图.csv', '伙伴名称,伙伴编码,负责人工号\n甲,Q1,0001\n乙,Q2,0002'), as_of='2026-02-28'))
        issues = partner_api.summary()['items']
        self.assertFalse(any(q['available'] for q in issues))
        self.assertFalse(any(q.get('chart') for q in issues))
        self.assertNotIn('0 位', json.dumps(issues, ensure_ascii=False))
        self.assertEqual([i['value'] for i in self.get('cockpit')['kpis']], [2] + ['—'] * 5)
        self.assertFalse(self.get('relations')['has_dated_actions'])
        self.assertEqual(self.get('digest')['items'], [])
        self.hr_import()
        self.assertEqual([q['id'] for q in partner_api.summary()['items'] if q['available']], ['partner_owners'])
        self.assertIn('0 家',next(q['summary'] for q in partner_api.summary()['items'] if q['id']=='partner_owners'))

    def test_imported_opportunities_lists_current_and_month_only_accounting(self):
        self.sales(('202601','A1','315'), ('202602','A2','800'))
        opps = '客户,渠道,项目阶段,产品\n客户甲,四时科技,测试,服务器\n客户乙,清远,初步,备件'
        lists = ('伙伴编码,名单级别,名单范围,生效日期,到期日期,原因\n'
                 '011,黑名单,部门,2026-01-12,,待复核\n012,黄,公司,2026-01-01,2026-01-31,已结束\n'
                 '012,黄,政府,2026-03-01,,尚未开始')
        self.commit(self.preview(upload('地图.csv', MAP), upload('项目机会点.csv', opps),
                                 upload('风险名单.csv', lists), contract_sheet(('011','A1'),('011','A2')),
                                 as_of='2026-02-28'))
        watch = self.get('watch')
        self.assertEqual(sum(e['active'] for e in watch['lists']), 1)
        self.assertEqual({e['kind'] for e in watch['hits']}, {'在途机会','合同入账','生效当月','拓展动作'})
        self.assertEqual(sum(e['severity'] == '高' for e in watch['hits']), 2)
        ops = self.get('map')['opps']
        self.assertTrue(ops[0]['pid'])
        self.assertFalse(ops[1]['pid'])  # no fuzzy join
        self.assertEqual(self.get('digest')['high'], 2)
        self.assertEqual(self.get('digest')['card']['msg_type'], 'interactive')
        with self.assertRaises(ValueError):
            self.post('feishu')

    def test_complete_partial_resource_values_and_zeroes(self):
        self.sales(('202601','C1','1000'), ('202601','C2','0.00'))
        budget = ('伙伴编码,专职对接人数,认证工程师人数,备货垫资（万元）,联合市场（万元）,样机台数,联合实验室数\n'
                  '011,0,0,0,0,0,0\n012,2,1,10.30,1,1,1\n013,,2,,,3,')
        self.commit(self.preview(upload('地图.csv', MAP+'013,云鹤公司,,,,,,,,,\n'), upload('资源投入.csv', budget),
                                 contract_sheet(('011','C1'),('012','C2')), as_of='2026-01-31'))
        b = self.get('business')
        self.assertEqual((b['median_x'], b['median_y']), (50,500))
        self.assertEqual([r['quad'] for r in b['resources']], ['待转化','需绑定','待补资料'])
        self.assertEqual(b['resources'][0]['p_stock_wan'], 10.3)
        self.assertEqual(b['resources'][1]['p_stock_wan'], 0)
        self.assertIsNone(b['resources'][2]['p_stock_wan'])
        self.assertIsNone(b['resources'][2]['index'])
        self.assertIsNone(b['resources'][2]['roi'])

    def test_two_stage_import_token_scope_restore_and_stale_writes(self):
        first = self.preview(as_of='2026-01-31')
        second = self.preview(as_of='2026-02-28')
        with self.assertRaises(ValueError):
            self.commit(first, uid='another-user')
        with patch.object(learning, '_DB', self.folder/'other.sqlite'):
            with self.assertRaises(ValueError):
                self.commit(first)
        original = self.get('sources')['current']['revision']
        changed = self.commit(first)
        for old in [first,second]:
            with self.assertRaises(ValueError):
                self.commit(old)
        with self.assertRaises(ValueError):
            self.post('restore', revision=original,base=first['base'])
        with self.assertRaises(ValueError):
            self.post('restore',revision='unknown',base=changed['base'])
        again = self.post('restore', revision=original,base=changed['base'])
        self.assertEqual(again['current']['source'],'demo')
        self.assertNotEqual(again['base'],first['base'])
        restored = self.post('restore',revision=changed['current']['revision'],base=again['base'])
        self.assertEqual(restored['current']['as_of'],'2026-01-31')
        expiring = self.preview()
        with patch('app.partner_store.time.monotonic', return_value=1e20):
            with self.assertRaises(ValueError):
                self.commit(expiring)

    def test_concurrent_previews_only_one_accepted(self):
        previews = [self.preview(as_of='2026-01-31'), self.preview(as_of='2026-02-28')]
        def run(prev):
            try:
                return self.commit(prev)['current']['as_of']
            except ValueError:
                return None
        with ThreadPoolExecutor(max_workers=2) as pool:
            result = list(pool.map(run, previews))
        self.assertEqual(sum(bool(v) for v in result),1)
        self.assertEqual(len(self.get('sources')['versions']),2)

    def test_quick_entry_undo_reimport_privacy_and_hr_refresh(self):
        self.hr_import()
        self.commit(self.preview(as_of='2026-02-28'))
        before = partner_api.summary()
        person = partner_api.person_work('0001','import')
        action = self.post('parse', text='2月18日 拜访四时科技总经理陈林，关注授权；2月19日准备后续')
        self.assertEqual(action['kind'],'exec_visit')
        self.assertEqual(action['date'],'2026-02-18')
        record = dict(kind=action['kind'],pid=action['pid'],base=action['base'],date=action['date'],
                      text=action['text'],theirs=[dict(name='陈林',title='总经理',level='高层')])
        pending = self.preview()
        saved = self.post('save', **record)
        with self.assertRaises(ValueError):
            self.post('save', **record)
        with self.assertRaises(ValueError):
            self.commit(pending)
        self.assertEqual(len(self.get('people')['recent_inputs']),1)
        self.assertEqual(len(self.get('people',uid='other')['recent_inputs']),0)
        self.assertNotEqual(partner_api.summary()['dependency'],before['dependency'])
        after = partner_api.person_work('0001','import')
        self.assertEqual(after['actions']['ytd'],person['actions']['ytd'] + 1)
        self.assertEqual(self.get('profile',pid=action['pid'])['relation']['hi'],'活跃')
        copy = self.get('export')
        stage = self.preview(upload('导出.xlsx',copy))
        restored_version = self.get('sources')['current']['revision']
        duplicate = self.commit(stage)
        self.assertEqual(partner_api.person_work('0001','import')['actions']['ytd'], after['actions']['ytd'])
        with self.assertRaises(ValueError):
            self.post('revoke',id=saved['id'])
        self.post('restore',revision=restored_version,base=duplicate['base'])
        with self.assertRaises(ValueError):
            self.post('revoke',uid='other',id=saved['id'])
        self.post('revoke',id=saved['id'])
        self.assertEqual(partner_api.person_work('0001','import')['actions']['ytd'],person['actions']['ytd'])
        with self.assertRaises(ValueError):
            self.post('revoke',id=saved['id'])
        info = self.get('meta')
        self.post('save',base=info['base'],pid=action['pid'],kind='contact',name='安岚',title='技术总监',level='中层',
                  text='新增联系人安岚',phone='12345')
        self.assertNotIn('12345',json.dumps(self.get('people')))
        reimport = self.preview(upload('含新人物.xlsx',self.get('export')))
        self.commit(reimport)
        self.assertTrue(any(c['name']=='安岚' and c['phone']=='12345' for c in self.get('profile',pid=action['pid'])['people']))

    def test_demo_samples_save_and_name_recognition(self):
        r = self.post('parse',text='10月28日 王辉涵拜访凯峰总经理林振华，沟通安平项目，对方关注返点和授权')
        self.assertEqual((r['ours'][0]['emp_id'], r['kind'], r['theirs'][0]['name']),('H0007','exec_visit','林振华'))
        self.assertEqual(self.get('profile',pid=r['pid'])['name'],'凯峰科技公司')
        b = self.post('parse',text='补充：澜华系统集成 销售总监 魏峰，负责政府行业，电话 138****0001')
        self.assertEqual((b['theirs'][0]['name'], b['theirs'][0]['level']),('魏峰','中层'))
        j = self.post('parse',text='11月3日 和旻华系统集成一起联合拜访峻达市大数据局，推动 AI 服务器测试')
        self.assertEqual(j['kind'],'joint_visit')
        for text in ['拜访讨论 500 万元','签约 2.6 万元','项目金额 1020万']:
            self.assertEqual(list(partner_actions.events(text,2026,set())),[(None,text)])
        with self.assertRaises(ValueError):
            self.post('parse',text='2月30日 拜访四时')
        with self.assertRaises(ValueError):
            self.post('save',base=r['base'],pid=r['pid'],kind=r['kind'],date='2026-12-01',text='超出范围')

    def test_examples_export_template_demo_and_mixed_data(self):
        demo = self.get('template.xlsx', demo=1)
        for content in (partner_io.SAMPLE.read_bytes(), demo, self.get('export')):
            item = upload('改名.xlsx', content)
            p = self.preview(item)
            self.assertTrue(p['ok'],p['errors'])
            self.assertEqual((p['source'], p['count']), ('demo',265))
            self.assertFalse(self.preview(item,upload('map.csv',MAP))['ok'])
        with ZipFile(BytesIO(self.get('template.xlsx'))) as wb:
            self.assertIsNone(wb.testzip())
            xml = wb.read('xl/worksheets/sheet1.xml').decode()
            self.assertIn('伙伴名称',xml)
            self.assertNotIn('杜娜',xml)
        before = self.get('business')
        self.commit(self.preview(upload('导出.xlsx',demo)))
        self.assertEqual(self.get('business')['sync'],before['sync'])
        self.assertEqual(self.get('cockpit')['radar']['total'],265)
        self.assertEqual(len(self.get('map')['opps']),6)

    def test_plain_formats_and_well_formed_inline_text(self):
        for ext,text in [('csv','伙伴名称,负责人\n甲公司,乙'), ('tsv','伙伴名称\t负责人\n甲公司\t乙'),
                         ('txt','伙伴名称;负责人\n甲公司;乙'), ('json','[{"伙伴名称":"甲公司","负责人":"乙"}]')]:
            with self.subTest(ext=ext):
                r = self.preview(upload('map.' + ext,text))
                self.assertTrue(r['ok'],r['errors'])
                self.assertEqual(r['rows'][0][0],'甲公司')
        obj = {'伙伴地图':[{'伙伴编码':'X', '伙伴名称':'测试 & <地图> 公司', '合作历史备注':'=1+1'}],
               '伙伴动态':[{'伙伴编码':'X','动态标题':'<hello>', '动态日期':'2026-01-09'}]}
        self.commit(self.preview(upload('账.json',json.dumps(obj)),as_of='2026-01-31'))
        self.assertEqual(self.get('watch')['events'][0]['title'],'<hello>')
        out = self.get('export')
        with ZipFile(BytesIO(out)) as z:
            sheet = z.read('xl/worksheets/sheet1.xml').decode()
            self.assertIn('&lt;地图&gt;',sheet)
            self.assertNotIn('<f>',sheet)
        self.assertTrue(self.preview(upload('回读.xlsx',out))['ok'])

    def test_branch_qualifiers_and_explicit_aliases(self):
        ledger = ('伙伴名称,伙伴编码\n青禾（南京分公司）,N\n青禾（北京分公司）,B\n'
                  '远航软件（曾用名：洋帆电子）,Y\n洋帆电子,\n红帆集团/红帆软件,K\n')
        opp = ('客户,渠道,产品\n客户甲,青禾,主机\n客户乙,青禾（南京分公司）,终端\n'
               '客户丙,洋帆电子,网络\n客户丁,红帆软件,备件\n客户戊,项目（洋帆电子）,授权')
        self.commit(self.preview(upload('地图.csv',ledger),upload('项目.csv',opp),as_of='2026-10-08'))
        self.assertEqual(self.get('meta')['count'], 4)
        ids = {r['code']:r['pid'] for r in self.get('meta')['partners']}
        self.assertEqual([r['pid'] for r in self.get('map')['opps']], [None,ids['N'],ids['Y'],ids['K'],None])
        self.assertEqual(len(self.get('profile',pid=ids['Y'])['rows']), 2)
        self.assertEqual(self.preview(upload('地图.xlsx',self.get('export')))['count'],4)

    def test_formula_cells_and_cross_references_are_validated(self):
        data, meta, issues = partner_io.prepare(dict(files=[upload('表.csv',MAP)], as_of='2026-01-31'))
        self.assertFalse(issues['errors'])
        original = partner_io.workbook(data, meta['as_of'])
        modified = BytesIO()
        with ZipFile(BytesIO(original)) as src, ZipFile(modified, 'w') as dst:
            for entry in src.namelist():
                content = src.read(entry)
                if entry == 'xl/worksheets/sheet1.xml':
                    self.assertIn(b'<c r="E3"><v>2</v></c>',content)
                    content = content.replace(b'<c r="E3"><v>2</v></c>', b'<c r="E3"><f>1+1</f><v>2</v></c>')
                dst.writestr(entry,content)
        result = self.preview(upload('含公式.xlsx',modified.getvalue()))
        self.assertFalse(result['ok'])
        self.assertEqual(result['errors'][0]['field'],'排名')
        self.assertEqual(result['errors'][0]['row'],3)

    def test_invalid_records_do_not_write(self):
        original = self.get('sources')['base']
        cases = [
            '伙伴名称,排名\n甲公司,-1',
            '伙伴名称,专职对接人数\n甲公司,-8',
            '伙伴名称,备货垫资（万元）\n甲公司,-5.8',
            '伙伴名称,名单范围,名单级别,生效日期,到期日期\n甲公司,公司,黑,2026-02-01,2026-01-01',
            '伙伴名称,合同号\n甲公司,Z\n乙公司,Z',
            '伙伴名称,伙伴编码\n甲公司,001\n乙公司,001',
            '伙伴名称,伙伴编码\n甲公司,001\n甲公司,002\n甲公司,',
            '伙伴名称,认证级别\n甲公司,银牌\n甲公司,金牌',
            '伙伴名称,负责人,伙伴经理\n甲公司,甲,乙',
            '伙伴名称,层级\n甲公司,中层',
            '伙伴名称,负责人\n合计,甲',
            '人员名称,部门\n甲,销售部',
        ]
        for case in cases:
            with self.subTest(case=case):
                result = self.preview(upload('表.csv',case))
                self.assertFalse(result['ok'])
                self.assertTrue(result['errors'])
                self.assertFalse(result['token'])
        self.assertFalse(self.preview(as_of=['invalid'])['ok'])
        self.assertFalse(self.preview(dict(name='raw.csv',base64='abc!=10'))['ok'])
        self.assertFalse(self.preview(upload('地图.csv',MAP),contract_sheet(('9999','T1')))['ok'])
        self.assertEqual(self.get('sources')['base'],original)


if __name__ == '__main__':
    unittest.main()

"""One intake, two specialist ledgers, no shared accounting scope or personnel data in recommendations."""
from base64 import b64encode
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from zipfile import ZipFile

from app import domain_advice, domain_query, domains, learning, local_ai, ops_api, ops_query, ops_store, server


HR = '工号,姓名,部门,岗位\n0001,经办甲,试验事业部,伙伴经理\n0002,经办乙,渠道部,售前'
PT = '伙伴名称,负责人工号,伙伴编码\n海棠科技,0001,H001\n山茶软件,0003,H002'


class SharedIntake(unittest.TestCase):
    uid = 'domain-qa'

    def setUp(self):
        self.enterContext(patch.dict('os.environ', XBOSS_SALES_CSV=''))
        self.enterContext(patch.object(local_ai, 'MODEL', ''))
        self.enterContext(patch.object(learning, '_DB', Path(self.enterContext(TemporaryDirectory())) / 'qa.db'))
        learning.init(learning._DB)

    def get(self, path, **fields):
        return ops_api.dispatch('GET', path, {k: [v] for k, v in fields.items()}, {}, self.uid)

    def post(self, path, **fields):
        return ops_api.dispatch('POST', path, {}, fields, self.uid)

    def prepare(self, domain, text):
        f = dict(name='试验.csv', base64=b64encode(text.encode()).decode())
        report = self.post('preview', domain=domain, files=[f], name='隔离台账', as_of='2026-12-19')
        self.assertTrue(report['ok'], report.get('errors'))
        return {'domain':domain, 'token':report['token'], 'base':report['base']}

    def test_existing_interfaces_opt_in_to_small_recommendations(self):
        for path in ('ideas', 'questions', 'ops/feed'):
            plain = server.api('GET', path, {}, {})
            self.assertNotIn('domains', plain)
            result = server.api('GET', path, {'include':['domains']}, {})['domains']
            self.assertEqual(set(result), {'hr', 'partner'})
            for section in result.values():
                if section['domain'] == 'hr':
                    self.assertEqual(['hr_efficiency'], [r['id'] for r in section['items']])
                else:
                    self.assertEqual(3, len(section['items']))
                for item in section['items']:
                    self.assertEqual(set(item), {'id','title','summary','url','severity','focus'})
                    self.assertNotIn('href', item)
        self.assertEqual(self.get('sources')['modules'], ['operations', 'sales', 'hr', 'partner'])
        self.assertEqual(server.api('GET', 'meta', {}, {})['modules'], domains.MODULES)
        self.assertEqual(server.api('GET', 'health', {}, {})['modules'], domains.MODULES)

    def test_sales_follow_opt_in_has_one_router_and_preserves_old_shape(self):
        def sales(text, **extra):
            return server.api('POST', 'analysis/follow', {}, dict(text=text, uid=self.uid, **extra))
        original = sales('北京代表处')
        shared = sales('北京代表处', include='domains')
        self.assertEqual(original, shared)
        self.assertIn('subject', shared)
        self.assertIn('96 人', sales('网络业务部有多少人', include='domains')['summary'])
        self.assertEqual('partner_sales', sales('按认证级别的合同金额', include='domains')['id'])
        self.assertEqual('index.html?scene=road&mode=sales', sales('开车', include='domains')['url'])
        self.assertEqual('clarify', sales('员工薪酬', include='domains')['type'])
        with self.assertRaises(ValueError):
            sales('伙伴负责人' * 100, include='domains')
        with self.assertRaises(ValueError):
            sales('网络业务部有多少人', include='domains', id='stale-drill')

    def test_specialist_routes_round_trip_through_the_original_query(self):
        for domain, n in [('hr', 5), ('partner', 8)]:
            group = self.get('domains', domain=domain)
            self.assertEqual(n, len(group['items']))
            for item in group['items']:
                with self.subTest(question=item['id']):
                    self.assertTrue(item['available'])
                    self.assertTrue(item['chart']['points'])
                    self.assertTrue(all(domains._allowed(domain,p['href']) for p in item['chart']['points']))
                    target = urlsplit(item['url'])
                    args = {k:v[0] for k,v in parse_qs(target.query).items()}
                    result = self.get('domain/detail', **args)
                    self.assertEqual(result['question']['summary'], item['summary'])
                    current = self.post('query', text=item['title'], period='202602', office='西部', revision='unrelated')
                    self.assertEqual(current['id'], item['id'])
                    self.assertEqual(current['revision'], group['revision'])
                    self.assertFalse({'office','period'} & current.keys())
                    self.assertEqual('offline', self.get('domain/explain', **args)['state'])

    def test_independent_versions_and_employee_id_join_both_directions(self):
        initial = ops_store.current()
        hr = self.get('sources', domain='hr')
        demo = self.get('domains', domain='partner')
        first = self.prepare('hr', HR)
        second = self.prepare('partner', PT)
        self.assertEqual(hr['base'], self.get('sources',domain='hr')['base'])
        self.assertEqual(demo['revision'], self.get('domains',domain='partner')['revision'])
        with self.assertRaises(ValueError):
            self.post('commit', **dict(first,domain='partner'))
        active_hr = self.post('commit', **first)
        self.assertEqual(2, active_hr['current']['count'])
        with self.assertRaisesRegex(ValueError, '版本'):
            self.get('domain/detail', domain='partner', revision=demo['revision'])
        active_pt = self.post('commit', **second)
        # Only the main application's imported summary is visible from a local CRM ledger.
        totals = server.api('GET', 'crm/partners', {'workspace': ['local']}, {})['summary']
        self.assertEqual(totals, dict(as_of='2026-12-19', total=2, core=0, actions=None, due=None))
        self.assertIsNone(server.api('GET', 'crm/partners', {'workspace': ['demo']}, {})['summary'])
        owners = self.get('domain/detail',domain='partner',id='partner_owners')
        self.assertEqual(2,owners['count'])
        self.assertIn('1 家', owners['question']['summary'])
        self.assertEqual('1 家',owners['question']['evidence'][1]['value'])
        self.assertNotIn('经办甲', str(self.get('domains')))
        self.assertNotIn('海棠科技', str(self.get('feed', include='domains')['domains']))
        self.assertNotIn('0001', str(owners['question']['chart']))
        self.assertEqual([], domains.recommendations(self.uid)['hr']['items'])
        self.assertEqual('empty', self.get('domain/explain', domain='hr', id='hr_plan',
                                           revision=self.get('domains', domain='hr')['revision'])['state'])
        self.post('restore', domain='hr',base=active_hr['base'],revision=hr['current']['revision'])
        self.assertEqual(active_pt['base'],self.get('sources',domain='partner')['base'])
        with self.assertRaisesRegex(ValueError, '版本'):
            self.get('domain/detail',domain='partner',revision=owners['revision'])
        self.assertEqual(initial,ops_store.current())

    def test_invalid_domain_or_stale_preview_cannot_write_to_monthly_table(self):
        initial = ops_store.current()
        for domain in ('sales','unknown','HR',[],{}):
            with self.assertRaises(ValueError):
                self.post('commit',domain=domain)
        with self.assertRaises(ValueError):
            ops_api.dispatch('POST','restore',{'domain':['partner']},{'domain':'hr'},self.uid)
        with self.assertRaises(ValueError):
            ops_api.dispatch('GET','sources',{'domain':['hr','hr']},{},self.uid)
        for domain, text in [('hr',HR),('partner',PT)]:
            preview = self.prepare(domain,text)
            stale = self.prepare(domain,text)
            with self.assertRaises(ValueError):
                ops_api.dispatch('POST', 'commit', {}, preview, 'wrong-user')
            self.post('commit', **preview)
            for entry in (preview, stale):
                with self.assertRaises(ValueError):
                    self.post('commit', **entry)
        self.assertEqual(initial,ops_store.current())

    def test_downloads_and_shared_domain_aliases(self):
        for domain in ('hr','partner'):
            for demo in ('0','1'):
                book = self.get('template.xlsx', domain=domain,demo=demo)
                with ZipFile(BytesIO(book)) as file:
                    self.assertIn('xl/workbook.xml',file.namelist())
                    self.assertIsNone(file.testzip())
            direct = server.api('GET',domain+'/sources',{}, {})
            self.assertEqual(self.get('sources',domain=domain)['current'],direct['current'])
        self.assertIn('工号', self.get('template.csv',domain='hr').decode('utf-8-sig'))

    def test_watch_is_scoped_and_mute_removes_home_recommendation(self):
        item = {'domain':'hr','id':'hr_efficiency','revision':self.get('domains',domain='hr')['revision']}
        self.post('domain/focus',**item,state='watch')
        self.assertEqual(item['id'],domains.recommendations(self.uid)['hr']['items'][0]['id'])
        self.assertEqual('',domains.detail('observer',item)['question']['focus'])
        self.assertEqual('watch',domains.detail(self.uid,item)['question']['focus'])
        self.post('domain/focus',**item,state='mute')
        self.assertNotIn(item['id'],[r['id'] for r in domains.recommendations(self.uid)['hr']['items']])
        self.post('domain/focus',**item,state='')
        self.assertEqual('',domains.detail(self.uid,item)['question']['focus'])
        for key in ('wrong','partner_watch','budget_pressure'):
            with self.assertRaises(ValueError):
                self.post('domain/focus',domain='hr',id=key,state='watch')

    def test_specialist_question_rejects_cross_scope_and_individual_data(self):
        for term in ('员工工资是多少','上月在岗人数','去年的伙伴签约','伙伴联系人电话','人力和伙伴哪个更多',
                     '记住今年优先看员工绩效','北京代表处在岗人数','伙伴最近一周的动作','上个月的人效'):
            with self.subTest(term=term):
                self.assertEqual('clarify',self.post('query',text=term)['type'])
        self.assertIsNone(domain_query.resolve(self.uid,'预算超支',{'mode':[]}))
        self.assertEqual('hr_headcount', self.post('query', text='我们公司现在有多少人？')['id'])
        self.assertIn('dept=',self.post('query',text='金融业务部有多少人')['url'])
        self.assertEqual('pt-cockpit.html',self.post('query',text='有多少家伙伴')['url'])

    def test_hr_headcount_respects_position_line_and_exact_department(self):
        for term, key, group, total in (
            ('伙伴经理有多少人', 'pos', '伙伴经理', 12),
            ('网络业务部在岗人数', 'line', '网络业务部', 96),
            ('渠道业务部一共有多少人', 'line', '渠道业务部', 68),
            ('金融业务部有多少人', 'dept', '金融业务部', 80),
            ('金融业务部业务线有几个人', 'line', '金融业务部', 80),
            ('政企BG有几人', 'bg', '政企BG', 207),
        ):
            with self.subTest(term=term):
                answer = self.post('query', text=term, mode='partner')
                self.assertEqual('hr', answer['mode'])
                self.assertIn(f'{group}在岗 {total} 人', answer['summary'])
                self.assertEqual([group], parse_qs(urlsplit(answer['url']).query)[key])
        for term in ('不存在的部门有多少人', '研发人员有多少人', '伙伴经理部门人数', '这个月有多少名员工'):
            self.assertEqual('clarify', self.post('query', text=term)['type'], term)
        for term in ('合同归属', '按认证级别的合同金额'):
            self.assertEqual('partner_sales', self.post('query', text=term, mode='partner')['id'])
        self.assertEqual('partner_owners', self.post('query', text='伙伴负责人覆盖')['id'])

    def test_related_navigation_respects_source_and_mute(self):
        def related():
            data = self.get('domain/detail', domain='hr', id='hr_headcount', include='related')
            return {q['id'] for q in data.get('related', [])}
        self.assertEqual(related(), {'hr_plan', 'partner_owners'})
        self.post('domain/focus', mode='hr', id='hr_plan', state='mute')
        self.assertEqual(related(), {'partner_owners'})
        self.post('commit', **self.prepare('partner', PT))
        self.assertEqual(related(), set())

    def test_question_links_reproduce_the_selected_rows_in_the_current_ledger(self):
        for domain, page in [('hr', 'hr-efficiency.html'), ('partner', 'pt-cockpit.html')]:
            summary = domains._adapter(domain).summary()
            revision = self.get('domains', domain=domain)['revision']
            for item in summary['items']:
                for point in [item, *item.get('chart', {}).get('points', [])]:
                    url = urlsplit(point['href'])
                    self.assertEqual(url.path, page)
                    query = dict(parse_qs(url.query), from_snapshot=[revision])
                    data = domains.dispatch(domain, 'GET', 'evidence', query, {}, self.uid)
                    rows = data['rows']
                    self.assertTrue(all(len(r) == len(data['headers']) for r in rows))
                    if domain == 'hr' and 'value' in point:
                        if item['id'] in ('hr_plan', 'hr_efficiency'):
                            self.assertEqual(float(rows[0][-1].rstrip('%')), point['value'])
                        elif item['id'] == 'hr_headcount':
                            self.assertEqual(rows[0][1], point['value'])
                        else:
                            self.assertEqual(len(rows), point['value'])
            with self.assertRaisesRegex(ValueError, '版本'):
                domains.dispatch(domain, 'GET', 'evidence', dict(query, from_snapshot=['old']), {}, self.uid)

    def test_financial_filters_only_restored_when_returning(self):
        current = self.get('current')
        financial = dict(office='上海代表处', period='202606', revision=current['revision'],
                         id='unknown', mode='partner', uid='other')
        answer = self.post('query', text='在岗人数', mode='partner', financial=financial)
        self.assertEqual('hr_headcount', answer['id'])
        self.assertNotIn('office', answer)
        restored = self.post('query', text='预算超支', mode='hr', financial=financial)
        self.assertEqual({k: financial[k] for k in ('office', 'period', 'revision')},
                         {k: restored[k] for k in ('office', 'period', 'revision')})

    def test_chat_keeps_context_only_for_the_active_page(self):
        def chat(text, state, prior=None):
            return ops_query.chat(dict(uid=self.uid,messages=[dict(content=text)],previous=prior,
                                       context=dict(page='insights.html',page_state=state)))
        page = dict(mode='hr', id='hr_efficiency',revision=self.get('domains',domain='hr')['revision'])
        ans = chat('下一步怎么查？',page)
        self.assertEqual('hr_efficiency',ans['ops_context']['id'])
        self.assertTrue(ans['analysis'])
        change = chat('哪些伙伴还没匹配负责人？',page,ans['ops_context'])
        self.assertEqual('partner_owners', change['ops_context']['id'])
        for state, target, sheet in ((page, 'pt-cockpit.html', 'relation'),
                                     (dict(page, id='hr_plan'), 'hr-efficiency.html', 'plan')):
            action = chat('看明细', state, change['ops_context'])['actions'][0]
            self.assertEqual(target, action['page'])
            self.assertEqual(sheet, action['params']['sheet'])
            self.assertTrue(action['params']['from_snapshot'])
            self.assertTrue(action['params']['from_id'])
        self.assertIn('基准日',chat('上月呢',page)['reply'])
        self.assertIn('预算',chat('本月哪些代表处超预算？',page)['reply'])
        self.assertIn('版本',chat('为什么',dict(page,revision='old'))['reply'])

    def test_local_navigation_and_model_aggregates(self):
        for text,href in [('看看人力','hr-efficiency.html'),('打开伙伴关系','pt-cockpit.html?sheet=relation'),
                          ('打开 POC 管理','sales.html?view=poc'),('打开经营预测','insights.html?mode=forecast'),
                          ('打开负责人对应','pt-cockpit.html?view=owners'),('打开问题发现','insights.html'),
                          ('展开招聘来源','hr-efficiency.html?sheet=module&id=recruit_mix'),('打开伙伴数据接入','sources.html#partner'),
                          ('切换到钓鱼','index.html?scene=lake'),('星际航行','index.html?scene=space')]:
            self.assertEqual(href,self.post('query',text=text)['url'])
        fake = dict(id='hr_plan',summary='内部姓名',evidence=[
            dict(label='累计收入',value='8 万元'),dict(label='进度目标',value='1.2 亿元'),
            dict(label='正式在岗',value='姓名'),dict(label='工号',value='0007')])
        values=domain_advice.facts(fake)
        self.assertEqual({'累计收入':'8 万元','进度目标':'1.2 亿元'}, values)
        verify='对照收入台账和进度目标的填报月份。'
        with patch.object(local_ai,'generate',return_value={'paths':[
                dict(hypothesis='是否收入台账还缺跨期记录？',verify=verify),
                dict(hypothesis='是否收入已到达九十九亿元？',verify=verify),
                dict(hypothesis='是否应该因编制变更而解雇人员？',verify=verify)]}) as model:
            paths=domain_advice.generate(fake['id'],values)['paths']
        self.assertEqual(len(paths),1)
        self.assertNotIn('姓名',str(model.call_args.args[1]['汇总']))
        self.assertNotIn('0007',str(model.call_args))

    def test_model_rejects_date_shortcuts_and_wrong_accounting_scope(self):
        for key, title, advice in [
            ('partner_sales', '是否所有合同都落在本次核查的会计月范围内？', '核对合同签约日期是否在本期会计月内。'),
            ('partner_watch', '是否在途合同的入账和签约日期不一致？', '查看合同台账的签约日和入账日是否相同。'),
            ('hr_plan', '是否存在收入未入账的情况？', '对照合同签署日期确认本期收入。'),
            ('partner_relation', '是否高层接触记录超出有效期？', '核对高层接触日期与当前日期差距。'),
            ('hr_efficiency', '是否有人转岗后仍归原岗位？', '查看产出记录是否按在岗天数拆分归属。'),
        ]:
            with self.subTest(key=key), patch.object(local_ai, 'generate', return_value={
                    'paths': [dict(hypothesis=title, verify=advice)]}):
                self.assertEqual({}, domain_advice.generate(key, {}))

    def test_legacy_ledger_survives_missing_specialist(self):
        from app import partner_api
        with patch.object(partner_api,'summary',side_effect=ValueError('内含私人字段的错误')):
            result = self.get('feed', include='domains')
        self.assertEqual(result['size'],60)
        self.assertEqual('unavailable',result['domains']['partner']['source'])
        self.assertNotIn('私人字段',str(result['domains']))
        self.assertIn('hr',result['domains'])


if __name__ == '__main__':
    unittest.main()

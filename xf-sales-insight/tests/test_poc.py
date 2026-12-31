"""POC projects, immutable task results and reviewed imports in an isolated CRM."""
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import json

from app import learning, server


class Poc(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.dict('os.environ', XBOSS_SALES_CSV='', XBOSS_CRM_API_BASE=''))
        self.enterContext(patch.object(learning,'_DB',root/'poc.db'))
        self.enterContext(patch.object(learning.offline, 'kick'))
        self.enterContext(patch.object(learning,'_now',return_value=datetime(2026,6,1)))
        learning.init(learning._DB)
        self.customer = self.post('customer',name='东湖客户',office='武汉')['customer']
        self.deal = dict(code='X1', product='服务器',customer=self.customer,outcome='open')
        self.post('deal', **self.deal)
        self.terms = dict(amount='2000000', margin='20', before='30', after='60', budget='2200000',
                          approval='已批准', funded='已落实', sign='2026-06-23',
                          window='2026-06-15', deadline='2026-06-30')
        self.item = dict(run=dict(code='PC1',deal='X1',title='关键应用测试',stage='转化跟踪',
                                  result='通过',accepted='认可',decision='同意投入',finished='2026-05-01',
                                  reason='应客户要求延长测试一天'),
                         terms=self.terms, tests=[dict(metric='吞吐量',criteria='达到基线',agreed='是',
                                  ours='达到基线',verdict='通过',advantage='低功耗')],
                         resources=[dict(name='样机',plan='10',rate='5000',used='11',price='5000')])

    def get(self, path='poc', space='local', **query):
        return server.api('GET','crm/'+path,dict(workspace=[space],**query),{})

    def post(self, path, space='local', revision=None, **body):
        rev=revision or self.get('workspace',space)['revision']
        return server.api('POST','crm/'+path,{},dict(body,workspace=space,revision=rev))

    def save(self, obj, edit=False):
        p = self.post('poc/preview',record=obj,edit=edit)
        self.assertTrue(p['token'])
        self.post('poc/commit',token=p['token'],confirmed=True)
        return p['items'][0]

    def test_immutable_preview_confirmation_revision_and_changes(self):
        p=self.post('poc/preview',record=self.item)
        self.assertEqual(self.get()['records'], [])
        with self.assertRaisesRegex(ValueError,'确认'):
            self.post('poc/commit',token=p['token'])
        self.post('poc/commit',token=p['token'],confirmed=True,amount='9999')
        with self.assertRaises(ValueError):
            self.post('poc/commit',token=p['token'],confirmed=True)
        row,=self.get()['rows']
        self.assertEqual((row['amount'],row['planned'],row['actual']),(200000000,5000000,5500000))
        self.assertEqual((row['gain'],row['gross'],row['weighted']), (7000000,40000000,120000000))
        self.assertEqual((row['overrun'],row['ratio']),(.1,.025))
        self.assertIn('资源超支',self.get()['records'][0]['flags'])
        self.terms['budget']='500'
        preview=self.post('poc/preview',record=self.item,edit=True)
        self.post('customer',name='新客户')
        with self.assertRaises(ValueError):
            self.post('poc/commit',token=preview['token'],confirmed=True)
        self.assertEqual(self.get()['rows'][0]['weighted'],120000000)
        self.save(self.item,True)
        self.assertIsNone(self.get()['rows'][0]['weighted'])
        with learning._db() as cx:
            self.assertEqual(cx.execute("SELECT count(*) FROM crm_poc_changes").fetchone()[0],2)

    def test_one_deal_multiple_projects_and_three_different_results(self):
        self.save(self.item)
        self.item['run']['code']='PC2'
        self.save(self.item)
        result=self.get()
        row,=result['rows']
        self.assertEqual((row['count'],row['planned'],row['amount'],row['weighted']),(2,10000000,200000000,120000000))
        self.terms['amount']='1500000'
        changes=self.save(self.item,True)
        self.assertEqual(changes['peers'],1)
        self.assertEqual({r['terms']['amount'] for r in self.get()['records']},{'1500000'})
        self.post('deal',**dict(self.deal,outcome='lost',closed='2026-05-30',edit=True,confirmed=True))
        r=self.get()
        self.assertTrue(r['rows'][0]['passed'])
        self.assertIsNone(r['rows'][0]['weighted'])
        self.assertEqual(r['observations'][0],dict(label='已登记 POC',total=1,closed=1,won=0))
        self.assertFalse(self.get(office=['上海'])['records'])
        self.assertEqual(len(self.get(office=['武汉'])['records']),2)

    def test_required_information_and_decision_gate(self):
        for key, value in [('after','105'),('amount','1.567'),('deadline','2026-06-01'),
                           ('owner','H0001'),('won_amount','1')]:
            with self.subTest(key=key),self.assertRaises(ValueError):
                self.post('poc/preview',record=dict(self.item,terms=dict(self.terms,**{key:value})))
        for key,value in [('deal','other'),('finished','2027-01-01'),('decision','暂缓')]:
            with self.subTest(key=key),self.assertRaises(ValueError):
                self.post('poc/preview',record=dict(self.item,run=dict(self.item['run'],**{key:value})))
        with self.assertRaisesRegex(ValueError,'例外'):
            self.post('poc/preview',record=dict(self.item,terms={},run=dict(self.item['run'],reason='')))
        with self.assertRaisesRegex(ValueError,'重复明细'):
            self.post('poc/preview',record=dict(self.item,resources=self.item['resources']*2))
        with self.assertRaisesRegex(ValueError,'工号'):
            self.post('poc/preview',record=dict(self.item,resources=[dict(name='技师',kind='人力',emp='H0001',plan='1',rate='2')]))

    def test_csv_append_only_duplicates_and_partial_costs(self):
        raw=('POC编号,商机编号,验证目标,资源类型,资源名称或设备编号,预计数量,预计单价（元）,验证指标,支持内容\n'
             'P1,X1,场景,设备,服务器A,4.5,20.01,时延,研发支持\n'
             'P1,,,差旅,住宿,1,100,带宽,\nP2,X1,其他,,,,,,')
        p=self.post('poc/preview',csv=raw)
        self.assertEqual(len(p['items']),2)
        self.assertEqual(p['items'][0]['planned'],19005)
        self.post('poc/commit',token=p['token'],confirmed=True)
        obj=next(o for o in self.get()['records'] if o['run']['code']=='P1')
        self.assertEqual((len(obj['tests']),len(obj['resources']),len(obj['supports'])), (2,2,1))
        self.assertIsNone(obj['actual'])
        self.assertIsNone(self.get()['rows'][0]['gain'])
        again=self.post('poc/preview',csv=raw)
        self.assertEqual((again['skipped'],again['token']),(['P1','P2'],''))
        for wrong in [raw.replace('场景','篡改'),raw.replace('P1,,,','P1,,另一目标,'),raw+'\nP3,X3,未知,,,,,,',
                      raw.replace('商机编号','字段'),raw.replace('资源类型','资源名称或设备编号')]:
            with self.assertRaises(ValueError):
                self.post('poc/preview',csv=wrong)
        self.assertEqual(len(self.get()['records']),2)

    def test_verified_metrics_use_each_deal_once_and_last_preclose_result(self):
        self.item['tests'][0]['ack']='是'
        first=self.save(self.item)
        self.assertEqual(first['economics']['gain'],7000000)
        self.item['run'].update(code='PC2',finished='2026-05-20')
        self.assertEqual(self.save(self.item)['economics']['gain'],2000000)
        self.post('deal',**dict(self.deal,outcome='won',contract='C-77',closed='2026-05-25',edit=True,confirmed=True))
        self.item['run'].update(code='PC3',finished='2026-05-30')
        self.item['tests'][0].update(metric='事后补测')
        self.save(self.item)
        g,=self.get()['segments']['metric']
        self.assertEqual((g['label'],g['deals'],g['won'],g['median'],g['timed']),('吞吐量',1,1,5,1))
        self.assertEqual(g['cost'],16500000)

    def test_survey_legacy_payload_and_grade_change_across_projects(self):
        self.save(self.item)
        with learning._db(True) as cx:
            record=json.loads(cx.execute("SELECT record FROM crm_pocs").fetchone()[0])
            for k in ('scenes','rivals','hardware'):
                record.pop(k)
            for k in ('categories','model_state','site','focus','contacted'):
                record['run'].pop(k)
            cx.execute("UPDATE crm_pocs SET record=?",(json.dumps(record),))
            cx.execute("UPDATE crm_poc_terms SET terms=?",(json.dumps(self.terms),))
        old,=self.get()['records']
        self.assertEqual((old['run']['result'],old['terms']['project_level'],old['scenes']),('通过','待定',[]))
        self.assertEqual(old['resources'][0]['name'],'样机')
        self.item['run']['code']='PC2'
        self.save(self.item)
        self.terms.update(account_level='战略',project_level='核心',pm='项目甲',industry='制造',region='华东')
        self.item['run'].update(categories='性能、功能、性能',support_mode='现场',knowledge='是')
        self.item['hardware']=[dict(device='主机',cards='4',units='2',vram='80')]
        self.item['rivals']=[dict(vendor='方案乙',delivery='已交付',satisfaction='一般',source='客户反馈')]
        self.assertEqual(self.save(self.item,True)['peers'],1)
        result=self.get()
        self.assertEqual({r['terms']['account_level'] for r in result['records']},{'战略'})
        self.assertEqual({r['run']['categories'] for r in result['records']},{'功能、性能',''})
        self.assertEqual(result['segments']['project_level'][0]['deals'],1)
        self.assertEqual(result['segments']['equipment'][0]['label'],'主机')
        self.assertEqual(result['segments']['satisfaction'][0]['codes'],['X1'])

    def test_scenario_thresholds_concurrency_and_missing_values(self):
        s=dict(scene='客服工单',department='服务台',concurrency='32',measured='32',ttft='1000',
               actual_ttft='1000.01',speed='1200',actual_speed='1200',quality='90',actual_quality='0',matched='是')
        self.item['scenes']=[s,dict(s,measured='16'),dict(s,matched='否'),dict(scene='第二部门'),
                             dict(s,actual_ttft='980',actual_quality='91')]
        with self.assertRaisesRegex(ValueError,'量化场景'):
            self.post('poc/preview',record=self.item)
        # A historical manual conclusion remains visible but cannot enter verified totals.
        self.item['run']['result']='未通过'
        self.save(self.item)
        with learning._db(True) as cx:
            raw=json.loads(cx.execute('SELECT record FROM crm_pocs').fetchone()[0])
            raw['run']['result']='通过'
            cx.execute('UPDATE crm_pocs SET record=?',(json.dumps(raw),))
        obj=self.get()['records'][0]
        self.assertFalse(obj['verified_pass'])
        result=obj['survey']
        self.assertEqual((result['failed'],result['passed'],result['incomplete']),(2,1,2))
        first,low,mismatch,empty,last=result['scenarios']
        self.assertEqual([c['state'] for c in first['checks']],['达标','未达标','达标','未达标'])
        self.assertEqual([c['gap'] for c in first['checks']],['0','0.01','0','90'])
        self.assertEqual([c['state'] for c in low['checks']],['未达标']+['并发未验证']*3)
        self.assertEqual({c['state'] for c in mismatch['checks']},{'待核口径'})
        self.assertEqual((empty['checks'],last['status']),([], '已达标'))
        self.assertIn('实测存在缺口',obj['flags'])
        self.assertEqual(obj['run']['result'],'通过')

    def test_survey_csv_links_the_right_customer_and_preserves_multiline_items(self):
        raw=('客户名称,POC编号,机会点编码,验证目标,客户等级,项目等级,测试类别,业务场景,使用部门,目标并发,测试硬件型号,竞品厂商或方案\n'
             '东湖客户,PC1,X1,验证,战略,一般,性能/解决方案,场景甲,部门一,5,样机,厂商甲\n'
             ',PC1,,,,,,场景乙,部门二,12,,厂商乙')
        for invalid in [raw.replace('东湖','西湖'),raw.replace('性能','未知分类'),raw.replace(',5,',',-1,'),
                        raw.replace('战略','重要'),raw.replace('场景乙',''),raw.replace('客户名称','商机编号')]:
            with self.assertRaises(ValueError):
                self.post('poc/preview',csv=invalid)
        p=self.post('poc/preview',csv=raw)
        self.post('poc/commit',token=p['token'],confirmed=True)
        self.assertEqual(self.post('poc/preview',csv=raw)['skipped'],['PC1'])
        o=self.get()['records'][0]
        self.assertEqual((len(o['scenes']),len(o['rivals']),len(o['hardware'])),(2,2,1))
        self.assertEqual(o['run']['categories'],'性能、解决方案')
        self.assertEqual(o['scenes'][1]['concurrency'],'12')

    def test_site_and_date_risks_are_separate_from_approval(self):
        self.item['run'].update(support_mode='远程',access='不满足',knowledge='是',dataset='未就绪')
        self.terms.update(purchase='2026-07-03',expires='2026-06-30')
        flags=self.save(self.item)['flags']
        self.assertTrue({'采购日超出窗口','采购前预算到期','现场条件有缺口','数据准备待核对'} <= set(flags))
        self.assertEqual(self.get()['records'][0]['survey']['days'],32)

    def test_project_tasks_history_and_acceptance(self):
        self.item['run'].update(stage='测试中',start='2026-04-28',finished='',result='待验证',accepted='待确认')
        self.item['tasks']=[dict(task_id='T1',task_name='接口',category='兼容性',target='全部成功'),
                            dict(task_id='T2',task_name='检索',category='业务场景',target='召回充分',critical='否')]
        first=dict(task_ref='T1',tested_on='2026-04-29',operator='李工',observed='旧版报错',judgment='未通过')
        again=dict(first,tested_on='2026-05-01',change='升级驱动',observed='全部成功',judgment='通过')
        self.item['attempts']=[first]
        self.save(self.item)
        o,=self.get()['records']
        self.assertEqual((o['progress']['failed'],o['progress']['tested']),(1,1))
        for bad in ([],[dict(first,observed='改写')],[first,dict(again,change='')],
                    [first,dict(again,tested_on='2026-04-28')],[first,dict(again,task_ref='T3')]):
            with self.assertRaises(ValueError):
                self.post('poc/preview',record=dict(self.item,attempts=bad),edit=True)
        with self.assertRaisesRegex(ValueError,'验收条件'):
            self.post('poc/preview',record=dict(self.item,tasks=[dict(self.item['tasks'][0],critical='否')]),edit=True)
        self.item['run'].update(stage='已完成',finished='2026-05-03',result='有条件通过')
        with self.assertRaisesRegex(ValueError,'关键任务'):
            self.post('poc/preview',record=self.item,edit=True)
        self.item['attempts'].append(again)
        self.save(self.item,True)
        s=self.get()['stats']
        self.assertEqual([s[k] for k in ('projects','tasks','attempts','repeats','first_pass','tested','repeated')],[1,2,2,1,0,1,1])
        self.assertEqual(s['mean_days'],5)
        self.assertIsNone(self.get()['rows'][0]['weighted'])
        self.item['run'].update(result='通过')
        with self.assertRaisesRegex(ValueError,'有条件通过'):
            self.post('poc/preview',record=self.item,edit=True)
        self.item['attempts'].append(dict(again,task_ref='T2'))
        self.save(self.item,True)
        row,=self.get()['rows']
        self.assertTrue(row['passed'])
        self.assertIsNone(row['weighted'])
        self.item['run']['accepted']='认可'
        self.save(self.item,True)
        self.assertEqual(self.get()['rows'][0]['weighted'],120000000)
        self.assertEqual(self.get()['stats']['first_pass'],1)

    def test_project_count_exposure_blocking_and_pause(self):
        self.save(self.item)
        self.item['run'].update(code='PC2',result='未通过')
        self.save(self.item)
        summary=self.get('poc/summary')
        s=summary['stats']
        self.assertEqual([s[k] for k in ('customers','deals','projects','amount','budget','passed')],[1,1,2,200000000,220000000,1])
        self.assertFalse(summary['rows'][0]['passed'])
        self.assertIsNone(summary['rows'][0]['weighted'])
        self.item['run'].update(result='通过')
        self.terms['tracking']='暂停跟进'
        self.save(self.item,True)
        self.assertTrue(self.get()['rows'][0]['passed'])
        self.assertIsNone(self.get()['rows'][0]['weighted'])

    def test_separate_scene_requirements_and_execution(self):
        self.item['scenes']=[dict(scene='工单',scene_id='S1',concurrency='64',ttft='1000')]
        self.item['tasks']=[dict(task_id='L',task_name='高峰期',target='并发时延达标',category='性能',target_scene='S1')]
        a=dict(task_ref='L',tested_on='2026-04-29',operator='李工',observed='实测',judgment='通过',
               comparable='是',load='32',delay='820')
        self.item['attempts']=[a]
        with self.assertRaisesRegex(ValueError,'场景'):
            self.post('poc/preview',record=self.item)
        a['judgment']='未通过'
        self.item['attempts'].append(dict(a,load='64',judgment='通过',change='调整内存'))
        self.save(self.item)
        item,=self.get()['records']
        self.assertEqual(item['survey']['passed'],1)
        self.assertEqual(item['scenes'][0]['measured'],'')
        self.assertEqual(item['survey']['scenarios'][0]['checks'][0]['value'],'64')
        self.item['scenes'][0]['concurrency']='32'
        with self.assertRaisesRegex(ValueError,'历史场景'):
            self.post('poc/preview',record=self.item,edit=True)

    def test_csv_project_and_attempts_round_trip(self):
        csv=('POC编号,项目名称,机会点编码,阶段,投入决策,决策依据或例外说明,任务编号,任务名称,任务验收要求,实测所属任务编号,实测日期,测试人,本次实测结果,本次结论,测试环境与整改内容\n'
             'A,接口测试,X1,测试中,同意投入,客户提出要求,T1,登录,正常响应,T1,2026-05-11,李工,登录失败,未通过,\n'
             'A,,,,,,,,,T1,2026-05-12,李工,登录成功,通过,修复登录组件')
        p=self.post('poc/preview',csv=csv)
        self.post('poc/commit',token=p['token'],confirmed=True)
        self.assertEqual(self.get()['stats']['attempts'],2)
        self.assertEqual(self.post('poc/preview',csv=csv)['skipped'],['A'])
        with self.assertRaises(ValueError):
            self.post('poc/preview',csv=csv.replace('登录成功','登录出错'))

    def test_acceptance_needs_approval_execution_and_actual_evidence(self):
        for overrides, tests in [({'stage':'待调研','decision':'不予投入'}, []),
                                 ({'stage':'待调研'}, self.item['tests']), ({}, []),
                                 ({}, [dict(metric='接口',verdict='通过')])]:
            with self.subTest(overrides=overrides, tests=tests), self.assertRaises(ValueError):
                self.post('poc/preview', record=dict(self.item, run=dict(self.item['run'],**overrides), tests=tests))
        with self.assertRaises(ValueError):
            self.post('poc/preview', csv='POC编号,项目名称,机会点编码,阶段,投入决策,技术结论,实际验证日\n'
                      'P,接口,X1,待调研,不予投入,通过,2026-05-01')
        self.save(self.item)
        with learning._db(True) as cx:
            record = json.loads(cx.execute('SELECT record FROM crm_pocs').fetchone()[0])
            record['run'].update(stage='待调研', decision='不予投入')
            record['tests'] = []
            cx.execute('UPDATE crm_pocs SET record=?',(json.dumps(record),))
        data = self.get()
        self.assertEqual(data['records'][0]['run']['result'], '通过')
        self.assertFalse(data['records'][0]['verified_pass'])
        self.assertEqual(data['stats']['passed'], 0)
        self.assertEqual((data['stats']['verdicts'], data['stats']['unverified']), (0,1))
        self.assertFalse(data['rows'][0]['passed'])
        self.assertIsNone(data['rows'][0]['weighted'])

    def test_unmeasured_target_prevents_pass_even_with_an_older_indicator(self):
        self.item['scenes'] = [dict(scene='接口', concurrency='64')]
        with self.assertRaisesRegex(ValueError, '量化场景'):
            self.post('poc/preview', record=self.item)
        self.item['scenes'][0].update(measured='64', matched='是')
        self.save(self.item)
        self.assertTrue(self.get()['records'][0]['verified_pass'])

    def test_resource_conflict_survives_office_filter_without_leaking_totals(self):
        other = self.post('customer', name='新客户', office='成都')['customer']
        self.post('deal', **dict(self.deal, code='X2', customer=other))
        self.item['run'].update(stage='测试中',result='待验证',finished='',accepted='待确认')
        self.item['resources'][0].update(from_day='2026-06-01',to_day='2026-06-07')
        self.save(self.item)
        self.item['run'].update(code='PC2',deal='X2')
        self.save(self.item)
        for office, conflict in [('武汉','PC2'), ('成都','PC1')]:
            data=self.get(office=[office])
            row,=data['records']
            self.assertEqual(row['conflicts'], [[conflict]])
            self.assertEqual(data['stats']['projects'],1)
            self.assertIn('资源排期重叠', self.get('poc/summary', office=[office])['alerts'][0]['flags'])
        self.item['resources'][0].update(returned='2026-06-01')
        self.save(self.item,True)
        self.assertEqual(self.get(office=['武汉'])['records'][0]['conflicts'], [[]])

    def test_shared_account_grade_preview_and_resource_conflicts(self):
        self.post('deal',**dict(self.deal,code='X2'))
        self.item['run'].update(stage='测试中',result='待验证',finished='',accepted='待确认')
        self.item['resources'][0].update(from_day='2026-06-01',to_day='2026-06-07')
        self.save(self.item)
        self.item['run'].update(code='PC2',deal='X2')
        self.save(self.item)
        self.assertTrue(all('资源排期重叠' in o['flags'] for o in self.get()['records']))
        self.item['resources'][0].update(returned='2026-06-01')
        self.terms.update(account_level='战略',project_level='核心')
        self.assertEqual(self.save(self.item,True)['affected'],['PC1'])
        result=self.get()['records']
        self.assertFalse(any('资源排期重叠' in o['flags'] for o in result))
        self.assertEqual({o['terms']['account_level'] for o in result},{'战略'})
        self.assertEqual({o['terms']['project_level'] for o in result},{'核心','待定'})

    def test_demo_isolation_ai_consent_and_verified_anonymous_groups(self):
        s=self.get('poc/summary','demo')
        self.assertTrue(s['partners'] and s['employees'] and s['alerts'])
        self.assertFalse(self.get()['records'])
        self.terms.update(pm='专属产品经理',industry='专属行业',region='专属大区')
        self.item.update(scenes=[dict(scene='敏感场景',department='客户内部部门')],
                         rivals=[dict(vendor='竞品名称',proof='客户反馈原文')],hardware=[dict(device='客户样机')])
        self.save(self.item)
        with patch.dict('os.environ',XBOSS_CRM_API_BASE='https://example.org/v1',
                        XBOSS_CRM_MODEL='test', XBOSS_CRM_API_KEY='fake'), patch('app.analysis_model.build_opener') as net:
            with self.assertRaisesRegex(ValueError,'确认'):
                self.post('poc/analyze')
            net.assert_not_called()
        one=dict(id='P1',question='客户是否确认验收标准？',verify='检查会议纪要和验收报告')
        with patch('app.local_ai.generate',return_value={'checks':[one,dict(one,id='P223'),one]}) as model:
            advice=self.post('poc/analyze')
            self.assertEqual(len(advice['checks']),1)
            sent=json.dumps(model.call_args.args[1],ensure_ascii=False)
            for secret in ['东湖客户','PC1','低功耗','2000000','X1','样机','专属','敏感场景','客户内部部门','竞品名称','反馈原文']:
                self.assertNotIn(secret,sent)

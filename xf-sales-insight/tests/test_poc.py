"""POC commercial terms, verification rounds and reviewed imports in an isolated CRM."""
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

    def test_one_deal_multiple_rounds_and_three_different_results(self):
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

    def test_demo_isolation_ai_consent_and_verified_anonymous_groups(self):
        s=self.get('poc/summary','demo')
        self.assertTrue(s['partners'] and s['employees'] and s['alerts'])
        self.assertFalse(self.get()['records'])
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
            for secret in ['东湖客户','PC1','低功耗','2000000','X1','样机']:
                self.assertNotIn(secret,sent)

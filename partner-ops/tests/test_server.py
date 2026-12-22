from pathlib import Path
import base64
import gzip
import copy
import hashlib
import io
import json
import re
import tempfile
import unittest
import concurrent.futures
import zipfile
from wsgiref.util import setup_testing_defaults
from server import Ledger, check_state, create_app, parse_sheet, ROOT

HOST='partner.zhang7z.xyz'
D={'partners':[{'id':'pa','name':'示例甲','sales':[1,2,3,4],'region':'西南','tier':'总代','owner':'测试',
  'industry':'综合','fit':'较高','revenue':1,'delivery':'待核验','strategic':True,'skills':['软硬集成'],
  'assigned':2,'performance':1,'contacts':[{'id':'ca','name':'黄甲','title':'总裁','star':True,'level':'高层','last':'','plan':''}]}],
   'visits':[{'id':'v1','pid':'pa','cid':'ca','body':'确认目标','day':'2026-01-01','author':'我','action':'业务对标'}],
   'voices':[],'inputs':[],'goals':[70,80,60,90],'rules':[1,1,1,0]}
def request(app,path='/',host=HOST,method='GET',body=b'',**headers):
    env={}
    setup_testing_defaults(env)
    if not isinstance(body,bytes):
        body=json.dumps(body).encode()
    env.update(PATH_INFO=path,REQUEST_METHOD=method,HTTP_HOST=host,CONTENT_LENGTH=str(len(body)))
    env.update(headers)
    env['wsgi.input']=io.BytesIO(body)
    seen=[]
    data=b''.join(app(env,lambda code,head:seen.extend([int(code[:3]),dict(head)])))
    return (*seen,data)


class TestBoundary(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp=tempfile.TemporaryDirectory()
        root=Path(cls.temp.name)
        cls.db=root/'workspace.db'
        cls.pubdb=root/'unused.db'
        cls.public=staticmethod(create_app(18766,True,cls.pubdb))
        cls.local=staticmethod(create_app(8766,False,cls.db))

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def test_public_no_ledger_no_write(self):
        for path in ('/api/workspace','/api/version','/api/parse','/workspace.db','/server.py','/../server.py','/static/../server.py','/api/ops','/api/partner/meta'):
            for method in ['GET','POST']:
                status,_,raw=request(self.public,path,method=method,HTTP_X_XBOSS='partner')
                self.assertEqual(status,404,path)
                self.assertNotIn('示例甲'.encode(),raw)
        self.assertFalse(self.pubdb.exists())
        self.assertEqual(request(self.public,method='POST')[0],404)
        self.assertTrue(json.loads(request(self.public,'/env.json')[2])['public'])

    def test_private_hostname_origin_and_same_site(self):
        host='127.0.0.1:8766'
        self.assertEqual(request(self.local,'/api/workspace',host,HTTP_X_XBOSS='partner')[0],200)
        for params in [{},{'HTTP_CF_RAY':'abc','HTTP_X_XBOSS':'partner'},
                       {'HTTP_X_XBOSS':'partner','HTTP_SEC_FETCH_SITE':'cross-site'}]:
            self.assertEqual(request(self.local,'/api/workspace',host,**params)[0],403)
        self.assertEqual(request(self.local,'/api/workspace',HOST,HTTP_X_XBOSS='partner')[0],403)
        self.assertEqual(request(self.public,'/',host)[0],403)
        self.assertEqual(request(self.local,'/api/workspace',host,'POST',{'data':D},HTTP_X_XBOSS='partner',HTTP_ORIGIN='https://'+HOST)[0],403)

    def test_public_privacy_integrity_cache(self):
        status,headers,data=request(self.public)
        self.assertEqual(status,200)
        self.assertIn("frame-ancestors 'none'",headers['Content-Security-Policy'])
        self.assertIn('noindex',headers['X-Robots-Tag'])
        self.assertNotIn('Access-Control-Allow-Origin',headers)
        self.assertNotIn('Set-Cookie',headers)
        self.assertEqual(request(self.public,HTTP_IF_NONE_MATCH=headers['ETag'])[0],304)
        self.assertEqual(request(self.public,method='HEAD')[2],b'')
        if (ROOT/'build/demo.html').is_file():
            js=re.search(rb'<script>(.*?)</script>',data,re.S)[1]
            digest=base64.b64encode(hashlib.sha256(js).digest()).decode()
            self.assertIn('sha256-'+digest,headers['Content-Security-Policy'])
            self.assertIn("connect-src 'none'",headers['Content-Security-Policy'])
            self.assertNotIn(b'<script src=',data)
            for ref in [b'/api/',b'/env.json',b'fetch(',b'XMLHttpRequest',b'WebSocket']:
                self.assertNotIn(ref,js)
            self.assertNotIn(b'tunnel.token',data)
            self.assertNotIn(b'/home/',data)
            self.assertNotIn(b'agent.zhang7z.xyz',data)
            self.assertNotIn('智能纪要'.encode(),data)

    def test_plain_http_upgrades_only_for_public_hostname(self):
        for h in [{'HTTP_X_FORWARDED_PROTO':'http'},{'HTTP_CF_VISITOR':'{"scheme": "http"}'}]:
            status,headers,_=request(self.public,**h)
            self.assertEqual(status,308)
            self.assertEqual(headers['Location'],'https://'+HOST+'/')
        self.assertEqual(request(self.public,HTTP_CF_VISITOR='{"scheme":"https"}')[0],200)
        self.assertEqual(request(self.local,host='127.0.0.1:8766')[0],200)

    def test_public_html_remains_identical_across_transports(self):
        code,h,body=request(self.public)
        self.assertEqual(code,200)
        self.assertIn('no-transform',h['Cache-Control'])
        self.assertNotIn('Content-Encoding',h)
        for enc in ['gzip','br, gzip','gzip;q=0.5, br']:
            _,headers,packed=request(self.public,HTTP_ACCEPT_ENCODING=enc)
            self.assertEqual(headers.get('Content-Encoding'),'gzip')
            self.assertEqual(gzip.decompress(packed),body)
        for enc in ['identity','gzip;q=0','gzip; q=0.00, br']:
            self.assertEqual(request(self.public,HTTP_ACCEPT_ENCODING=enc)[2],body)

    def test_real_write_read_version_and_conflict(self):
        host='127.0.0.1:8766'
        opts={'HTTP_X_XBOSS':'partner','HTTP_ORIGIN':'http://'+host}
        content={'rev':0,'reason':'新伙伴','data':D}
        status,_,raw=request(self.local,'/api/workspace',host,'POST',content,**opts)
        self.assertEqual(status,200)
        self.assertEqual(json.loads(raw)['rev'],1)
        self.assertEqual(request(self.local,'/api/workspace',host,'POST',content,**opts)[0],409)
        self.assertEqual(json.loads(request(self.local,'/api/workspace',host,**opts)[2])['data'],D)
        self.assertEqual(json.loads(request(self.local,'/api/version',host,'POST',{'rev':1},**opts)[2])['data'],D)
        self.assertEqual(request(self.local,'/api/version',host,'POST',{'rev':11},**opts)[0],400)
        self.assertEqual(request(self.local,'/api/workspace',host,'POST',b'{}',**opts)[0],400)

    def test_upload_preview_decodes_without_write(self):
        host='127.0.0.1:8766'
        before=Ledger(self.db).read()
        status,_,raw=request(self.local,'/api/parse',host,'POST','伙伴名称,级别\n示例,总代'.encode('gb18030'),
                         HTTP_X_FORMAT='csv',HTTP_X_XBOSS='partner',HTTP_ORIGIN='http://'+host)
        self.assertEqual(status,200)
        self.assertEqual(json.loads(raw)[0]['rows'][1][1],['示例','总代'])
        self.assertEqual(Ledger(self.db).read(),before)

    def test_no_lost_update_and_rolling_history(self):
        ledger=Ledger(Path(self.temp.name)/'rolling.db')
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            writes=list(pool.map(lambda n:ledger.write({'rev':0,'reason':str(n),'data':D}),range(6)))
        self.assertEqual(sum(bool(r) for r in writes),1)
        for i in range(1,35):
            ledger.write({'rev':i,'reason':'记录','data':D})
        self.assertEqual(ledger.read()['rev'],35)
        self.assertEqual(len(ledger.read()['history']),30)
        self.assertEqual(ledger.read(6)['data'],D)
        self.assertRaises(ValueError,ledger.read,5)

    def test_invalid_foreign_keys_and_amounts(self):
        for field,v in [('pid','none'),('cid','missing')]:
            state=copy.deepcopy(D);state['visits'][0][field]=v
            self.assertRaises(ValueError,check_state,state)
        for n in [-3,float('inf'),float('nan'),'x']:
            state=copy.deepcopy(D);state['partners'][0]['sales'][2]=n
            self.assertRaises(ValueError,check_state,state)

    def test_first_import_can_be_reverted_without_destroying_it(self):
        ledger=Ledger(Path(self.temp.name)/'original.db')
        ledger.write({'rev':0,'reason':'首份台账','data':D})
        self.assertEqual([x['rev'] for x in ledger.read()['history']],[1,0])
        self.assertIsNone(ledger.read(0)['data'])
        blank={k:[] if k not in ('rules','goals') else [0]*4 for k in D}
        ledger.write({'rev':1,'reason':'恢复到 V0','data':blank})
        self.assertEqual(ledger.read()['data'],blank)
        self.assertEqual(ledger.read(1)['data'],D)

    def test_validate_dates_categories_contacts_and_ratios(self):
        for path,item in [
            (('partners',0,'contacts',0,'last'),'2024-02-30'),
            (('partners',0,'contacts',0,'level'),'经理'),
            (('partners',0,'contacts',0,'name'),'   '),
            (('partners',0,'skills'),[1,2]),
            (('visits',0,'action'),'其他'),
            (('visits',0,'day'),'2055-01-01'),
            (('visits',0,'body'),''),
            (('goals',1),101), (('rules',3),200)
        ]:
            state=copy.deepcopy(D)
            t=state
            for k in path[:-1]:
                t=t[k]
            t[path[-1]]=item
            self.assertRaises(ValueError,check_state,state)

    def test_voice_needs_resolution_and_investments_validate_totals(self):
        state=copy.deepcopy(D)
        state['voices']=[dict(id='voice',pid='pa',day='2025-01-01',category='服务',body='反馈',
                              reply='已答复并确认',owner='测试',status='已闭环',source='用户')]
        state['inputs']=[dict(id='num',pid='pa',day='2025-01-01',value=0,qty=1,type='引荐资源',body='核对')]
        check_state(state)
        state['inputs'][0]['type']='样机'
        self.assertRaises(ValueError,check_state,state)
        state['inputs'][0]['value']=2.2
        check_state(state)
        state['voices'][0]['reply']=' '
        self.assertRaises(ValueError,check_state,state)

    def test_corrupt_or_unsupported_file(self):
        self.assertRaises(ValueError,parse_sheet,b'invalid','xlsx')
        self.assertRaises(ValueError,parse_sheet,b'','xls')
        self.assertRaises(ValueError,parse_sheet,b'','csv')

    def test_xlsx_sheet_hidden_and_formula(self):
        z=io.BytesIO()
        ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
        with zipfile.ZipFile(z,'w') as book:
            book.writestr('xl/workbook.xml',f'<workbook xmlns="{ns}" xmlns:r="rels"><sheets><sheet name="伙伴" r:id="r1"/><sheet name="历史" state="hidden" r:id="r2"/></sheets></workbook>')
            book.writestr('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="r1" Target="worksheets/s1.xml" Type="a/worksheet"/><Relationship Id="r2" Target="worksheets/s2.xml" Type="a/worksheet"/></Relationships>')
            book.writestr('xl/worksheets/s1.xml',f'<worksheet xmlns="{ns}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>伙伴名称</t></is></c></row><row r="10"><c r="A10" t="inlineStr"><is><t>示例</t></is></c></row></sheetData></worksheet>')
            book.writestr('xl/worksheets/s2.xml',f'<worksheet xmlns="{ns}"><sheetData><row r="1"><c r="A1"><f>1+1</f></c></row></sheetData></worksheet>')
        self.assertEqual(parse_sheet(z.getvalue(),'xlsx'),[{'name':'伙伴','rows':[[1,['伙伴名称']],[10,['示例']]]}])
        copybook=io.BytesIO()
        with zipfile.ZipFile(z) as src,zipfile.ZipFile(copybook,'w') as dest:
            for name in src.namelist():
                dest.writestr(name,src.read(name).replace(b' state="hidden"',b''))
        self.assertRaisesRegex(ValueError,'公式',parse_sheet,copybook.getvalue(),'xlsx')


if __name__=='__main__':
    unittest.main()

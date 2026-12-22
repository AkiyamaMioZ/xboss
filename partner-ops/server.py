"""xBoss 伙伴运营。两个独立进程，公网进程只有静态资源和运行模式。"""
from __future__ import annotations
import argparse
import base64
import contextlib
import gzip
import hashlib
import io
import json
import math
import mimetypes
import os
from pathlib import Path
import re
import sqlite3
import sys
from datetime import date, datetime
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / 'static'
LIMIT = 12 * 1024**2
ALLOWED = {'.css', '.html', '.js', '.svg', '.txt', '.woff2'}
CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; "
       "base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
HEADERS = [('X-Content-Type-Options', 'nosniff'), ('Referrer-Policy', 'no-referrer'),
           ('X-Frame-Options','DENY'), ('Content-Security-Policy', CSP),
           ('X-Robots-Tag', 'noindex, nofollow, noarchive'),
           ('Cross-Origin-Resource-Policy', 'same-origin'),
           ('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)')]


def parse_sheet(raw, extension):
    # 复用驾驶舱的受限 OOXML 和 CSV 读取器。独立发布包在 lib/ 内带同版文件。
    sys.path[:0] = [p for p in (str(ROOT / 'lib'), str(ROOT.parent / 'xf-sales-insight/app')) if p not in sys.path]
    import ops_io as xl
    if extension == 'xlsx':
        sheets = xl._xlsx(raw, {'expanded': 0})
    elif extension in ('csv','tsv'):
        sheets = [('表格', xl._csv_rows(xl._decode(raw), extension), False, False)]
    else:
        raise ValueError('请选择 XLSX、CSV 或 TSV 文件')
    result, count, chars = [], 0, 0
    for name, stream, hidden, _ in sheets:
        if hidden:
            continue
        rows = []
        for number, row in stream:
            if not any(str(c).strip() for c in row):
                continue
            count += 1
            chars += sum(len(c) for c in row)
            if count > 15000 or chars > 6000000 or len(row) > 128 or len(result) >= 32:
                raise ValueError('底表过大，请分批导入。每次最多 15000 行、128 列、32 张表')
            for c in row:
                if isinstance(c, xl._Invalid):
                    raise ValueError(f'{name} 第 {number} 行，{c}')
            rows.append([number, row])
        if rows:
            result.append({'name': name, 'rows': rows})
    if not result:
        raise ValueError('没有可见的数据行')
    return result


def check_state(data):
    def require(ok):
        if not ok:
            raise ValueError('台账格式或关联无效，请检查后重试')
    def walk(x):
        if isinstance(x, list):
            require(len(x) <= 50000)
            for a in x:
                walk(a)
        elif isinstance(x, dict):
            for k,v in x.items():
                require(k not in ('__proto__', 'prototype','constructor'))
                walk(v)
        elif isinstance(x,str):
            require(len(x) <= 4096 and '\0' not in x)
        else:
            require(x is None or isinstance(x, (float,int)) and math.isfinite(x))
    require(isinstance(data,dict))
    walk(data)
    require(set(data) == {'partners','visits','voices','inputs','rules','goals'})
    def valid_ids(items):
        require(isinstance(items,list))
        ids=set()
        for r in items:
            require(isinstance(r,dict) and isinstance(r.get('id'),str)
                    and re.fullmatch('[a-zA-Z0-9_-]{1,60}',r['id']) and r['id'] not in ids)
            ids.add(r['id'])
        return ids
    def money(n):
        return type(n) in (int,float) and 0 <= n <= 1e10
    def amounts(x,n):
        return isinstance(x,list) and len(x)==n and all(money(k) for k in x)
    local_day=datetime.now(ZoneInfo('Asia/Shanghai')).date()
    def day(s,planned=False):
        if not isinstance(s,str) or not re.fullmatch(r'\d{4}-\d\d-\d\d',s):
            return False
        try:
            value=date.fromisoformat(s)
            return value.year>=1900 and (planned or value<=local_day)
        except ValueError:
            return False
    def word(s):
        return isinstance(s,str) and bool(s.strip())
    def names(items):
        require(all(word(r.get('name')) for r in items))
        require(len({r['name'].strip() for r in items})==len(items))
    require(amounts(data['rules'],4) and amounts(data['goals'],4))
    require(max(data['rules']+data['goals'])<=100)
    partners = valid_ids(data['partners'])
    names(data['partners'])
    people = {}
    for p in data['partners']:
        require(amounts(p.get('sales'),4))
        require(all(money(p.get(k)) for k in ('performance','assigned','revenue')))
        require(all(word(p.get(k)) for k in ('region','owner','industry')))
        require(isinstance(p.get('strategic'),bool))
        require(p.get('tier') in ('总代','铂金','金牌','方案伙伴','其他'))
        require(p.get('delivery') in ('待核验','按约履行','有延误') and p.get('fit') in ('高','较高','一般'))
        require(isinstance(p.get('skills'),list) and all(x in ('软硬集成','AI FDE','解决方案','本地交付','行业咨询') for x in p['skills']))
        people[p['id']] = valid_ids(p.get('contacts'))
        names(p['contacts'])
        for c in p['contacts']:
            require(c.get('level') in ('高层','中层','接口人') and isinstance(c.get('title'),str))
            require(isinstance(c.get('star'),bool))
            require(c.get('last')=='' or day(c.get('last')))
            require(c.get('plan')=='' or day(c.get('plan'),True))
    for key in ['visits','voices','inputs']:
        valid_ids(data[key])
        for r in data[key]:
            require(isinstance(r.get('pid'),str) and r['pid'] in partners and word(r.get('body')))
            require(day(r.get('day')))
            if key == 'visits':
                require(isinstance(r.get('cid'),str) and r['cid'] in people[r['pid']])
                require(word(r.get('author')) and r.get('action') in ('业务对标','高层拜访','组织对接','赋能培训','联合拜访','政策解读','圈子活动'))
            if key == 'voices':
                require(word(r.get('owner')) and isinstance(r.get('source'),str) and isinstance(r.get('reply'),str))
                require(r.get('category') in ('服务','交付','营销','政策','产品','价格','投标'))
                require(r.get('status') in ('待响应','处理中','已闭环'))
                require(r['status']!='已闭环' or word(r['reply']))
            if key == 'inputs':
                require(r.get('type') in ('垫资','样机','MDB 资源','引荐资源'))
                require(type(r.get('qty')) is int and 1<=r['qty']<=1000000)
                require(money(r.get('value')) and (r['value']>0 or r['type']=='引荐资源'))


class Ledger:
    def __init__(self, path):
        self.path = path
        path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
        with self.open() as db:
            db.execute('CREATE TABLE IF NOT EXISTS snapshots (rev INTEGER PRIMARY KEY, stamp TEXT, reason TEXT, content TEXT)')

    @contextlib.contextmanager
    def open(self):
        with contextlib.closing(sqlite3.connect(self.path,timeout=8)) as db:
            with db:
                yield db

    def read(self, revision=None):
        with self.open() as db:
            db.execute('BEGIN')
            # 首次保存前是空台账，在可用历史内也允许恢复，恢复仍创建一个新版本。
            first_available = db.execute('SELECT MIN(rev) FROM snapshots').fetchone()[0]==1
            row = (db.execute('SELECT rev,content FROM snapshots ORDER BY rev DESC LIMIT 1')
                   if revision is None else db.execute('SELECT rev,content FROM snapshots WHERE rev=?',(revision,))).fetchone()
            if revision is not None and not row and not (revision==0 and first_available):
                raise ValueError('找不到这份历史版本')
            history=[{'rev':r,'stamp':t,'reason':s} for r,t,s in db.execute(
                'SELECT rev,stamp,reason FROM snapshots ORDER BY rev DESC LIMIT 30')]
            if first_available and len(history)<30:
                history.append({'rev':0,'stamp':'—','reason':'初始空白台账'})
        return {'rev':row[0] if row else 0,'data':json.loads(row[1]) if row else None,'history':history}

    def write(self, body):
        if type(body['rev']) is not int or not isinstance(body['reason'],str) or not body['reason'].strip():
            raise ValueError('台账版本或操作说明无效')
        check_state(body['data'])
        raw=json.dumps(body['data'],ensure_ascii=False,allow_nan=False,separators=(',',':'))
        with self.open() as db:
            db.execute('BEGIN IMMEDIATE')
            rev=db.execute('SELECT COALESCE(MAX(rev),0) FROM snapshots').fetchone()[0]
            if rev != body['rev']:
                return None
            stamp=datetime.now(ZoneInfo('Asia/Shanghai')).strftime('%Y-%m-%d %H:%M:%S')
            reason=str(body['reason'])[:90]
            db.execute('INSERT INTO snapshots VALUES(?,?,?,?)',(rev+1,stamp,reason,raw))
            db.execute('DELETE FROM snapshots WHERE rev<=?',(rev+1-30,))
        return {'rev':rev+1,'stamp':stamp,'reason':reason}


def create_app(port, public=True, db=None, hostname='partner.zhang7z.xyz'):
    hosts={f'localhost:{port}',f'127.0.0.1:{port}'}
    if public:
        hosts.add(hostname)
    ledger=None if public else Ledger(db)
    assets={}
    for file in STATIC.iterdir():
        if file.is_file() and not file.is_symlink() and file.suffix in ALLOWED:
            raw=file.read_bytes()
            mime=mimetypes.guess_type(file.name)[0] or 'application/octet-stream'
            if file.suffix in ('.css','.js','.html','.txt'):
                mime+='; charset=utf-8'
            assets['/'+file.name]=(raw,gzip.compress(raw,6),mime,'"'+hashlib.sha256(raw).hexdigest()[:20]+'"')
    active_headers=HEADERS
    bundle=ROOT/'build/demo.html'
    if public and bundle.is_file():
        raw=bundle.read_bytes()
        script=raw.split(b'<script>',1)[1].split(b'</script>',1)[0]
        digest=base64.b64encode(hashlib.sha256(script).digest()).decode('ascii')
        csp=CSP.replace("script-src 'self'", f"script-src 'sha256-{digest}'").replace("connect-src 'self'", "connect-src 'none'")
        active_headers=[(k,csp if k=='Content-Security-Policy' else v) for k,v in HEADERS]
        assets={'/index.html':(raw,gzip.compress(raw,7),'text/html; charset=utf-8','"'+hashlib.sha256(raw).hexdigest()[:20]+'"')}
    assets['/']=assets['/index.html']

    def app(env,start):
        method=env['REQUEST_METHOD']
        path=env['PATH_INFO']
        host=env.get('HTTP_HOST','').lower()
        def reply(code,content=b'',mime='application/json; charset=utf-8',extra=(),cache='no-store'):
            if not isinstance(content,bytes):
                content=json.dumps(content,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode()
            headers=active_headers+[('Cache-Control',cache),('Content-Type',mime)]+list(extra)
            if not code.startswith('304'):
                headers.append(('Content-Length',str(len(content))))
            start(code,headers)
            return [b'' if method=='HEAD' else content]

        if host not in hosts or (not public and any(k in env for k in
             ('HTTP_CF_RAY','HTTP_CF_CONNECTING_IP','HTTP_X_FORWARDED_FOR','HTTP_FORWARDED','HTTP_X_FORWARDED_HOST'))):
            return reply('403 Forbidden',{'error':'来源不符合访问范围'})
        if public and host==hostname and (
                env.get('HTTP_X_FORWARDED_PROTO')=='http' or
                re.search(r'"scheme"\s*:\s*"http"',env.get('HTTP_CF_VISITOR',''))):
            return reply('308 Permanent Redirect',b'',extra=[('Location','https://'+hostname+'/')])
        if method in ('GET','HEAD'):
            if path in assets:
                raw,packed,mime,tag=assets[path]
                zipped=bool(re.search(r'(?:^|,)\s*gzip\s*(?:;\s*q=(?!0(?:\.0*)?\s*(?:,|$))[.\d]+)?\s*(?:,|$)',
                                      env.get('HTTP_ACCEPT_ENCODING',''),re.I)) and len(raw)>700
                # 公开单页按脚本摘要执行。保持内容原样，避免代理附加脚本。
                cache='public, no-transform, no-cache' if public else 'no-cache'
                extra=[('ETag','W/'+tag),('Vary','Accept-Encoding')]
                if env.get('HTTP_IF_NONE_MATCH','')=='W/'+tag:
                    return reply('304 Not Modified',b'',mime,extra,cache)
                if zipped:
                    extra.append(('Content-Encoding','gzip'))
                return reply('200 OK',packed if zipped else raw,mime,extra,cache)
            if path=='/env.json':
                return reply('200 OK',{'public':public,'version':'1.0'})
            if path=='/healthz':
                return reply('200 OK',{'ok':True,'mode':'demo' if public else 'local'})
        if public or path not in ('/api/workspace','/api/parse','/api/version'):
            return reply('404 Not Found',{'error':'找不到资源'})
        if env.get('HTTP_X_XBOSS')!='partner' or env.get('HTTP_SEC_FETCH_SITE','same-origin')!='same-origin':
            return reply('403 Forbidden',{'error':'请从本机伙伴运营站点打开'})
        try:
            if method=='GET' and path=='/api/workspace':
                return reply('200 OK',ledger.read())
            if method!='POST':
                return reply('405 Method Not Allowed')
            if env.get('HTTP_ORIGIN')!='http://'+host:
                return reply('403 Forbidden',{'error':'来源校验失败'})
            size=int(env.get('CONTENT_LENGTH') or 0)
            if not 0<size<=LIMIT:
                return reply('413 Payload Too Large',{'error':'单次数据上限 12 MiB'})
            raw=env['wsgi.input'].read(size)
            if path=='/api/parse':
                return reply('200 OK',parse_sheet(raw,env.get('HTTP_X_FORMAT','')))
            data=json.loads(raw)
            if path=='/api/version':
                return reply('200 OK',ledger.read(int(data['rev'])))
            result=ledger.write(data)
            if result is None:
                return reply('409 Conflict',{'error':'另一窗口已更新台账，请刷新再提交。未覆盖其他人的修改。'})
            return reply('200 OK',result)
        except ValueError as e:
            return reply('400 Bad Request',{'error':str(e)[:200]})
        except (KeyError,TypeError,OverflowError,RecursionError):
            return reply('400 Bad Request',{'error':'数据结构无效，请核对文件'})
        except sqlite3.Error:
            return reply('503 Service Unavailable',{'error':'保存失败，请检查本机磁盘或稍后重试'})
    return app


if __name__=='__main__':
    from waitress import serve
    parser=argparse.ArgumentParser()
    parser.add_argument('--public-demo',action='store_true')
    parser.add_argument('--port',type=int)
    parser.add_argument('--hostname',default='partner.zhang7z.xyz')
    parser.add_argument('--database',type=Path,default=Path.home()/'.local/share/xboss-partner/workspace.sqlite')
    args=parser.parse_args()
    if args.public_demo and not (ROOT/'build/demo.html').is_file():
        parser.error('缺少公开演示页面，请先构建 build/demo.html')
    os.umask(0o077)
    port=args.port or (18766 if args.public_demo else 8766)
    serve(create_app(port,args.public_demo,args.database,args.hostname),host='127.0.0.1',port=port,
          threads=6,expose_tracebacks=False,ident='xBoss',channel_timeout=30,
          max_request_header_size=32768,max_request_body_size=(16384 if args.public_demo else LIMIT+1024))


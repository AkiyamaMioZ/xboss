"""只读验收。默认只检查本机的两种服务，可增加 --public 验证本项目固定域名。"""
import argparse
import base64
from hashlib import sha256
from http.client import HTTPConnection, HTTPSConnection
import json
from pathlib import Path
import re

HOST='partner.zhang7z.xyz'
BUNDLE=Path(__file__).resolve().parents[1]/'build/demo.html'


def fetch(origin,path,expected,secure=False,method='GET'):
    cls=HTTPSConnection if secure else HTTPConnection
    conn=cls(origin,timeout=25)
    try:
        conn.request(method,path,headers={'Accept-Encoding':'identity'})
        response=conn.getresponse()
        body=response.read()
        if response.status!=expected:
            raise RuntimeError(f'{origin}{path} 返回 {response.status}，预期 {expected}')
        print(f'{method} {origin}{path}  {response.status}')
        return response.headers,body
    finally:
        conn.close()


def check_demo(host,secure=False):
    headers,body=fetch(host,'/',200,secure)
    if body!=BUNDLE.read_bytes():
        raise RuntimeError('线上首页与当前构建不一致')
    digest=base64.b64encode(sha256(re.search(rb'<script>(.*?)</script>',body,re.S)[1]).digest()).decode()
    policy=headers['Content-Security-Policy'] or ''
    if ('sha256-'+digest) not in policy or "connect-src 'none'" not in policy:
        raise RuntimeError('公开页的资源策略或脚本摘要不符')
    if json.loads(fetch(host,'/healthz',200,secure)[1])!={'ok':True,'mode':'demo'}:
        raise RuntimeError('入口不是演示服务')
    for path in ('/api/workspace','/api/version','/api/parse'):
        fetch(host,path,404,secure)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--local-port',type=int,default=8766)
    parser.add_argument('--demo-port',type=int,default=18766)
    parser.add_argument('--public',action='store_true')
    args=parser.parse_args()
    mode=json.loads(fetch('127.0.0.1:'+str(args.local_port),'/healthz',200)[1])
    if mode!={'ok':True,'mode':'local'}:
        raise RuntimeError('本机服务状态不正确')
    check_demo('127.0.0.1:'+str(args.demo_port))
    if args.public:
        check_demo(HOST,True)
        h,_=fetch(HOST,'/',308,False,'HEAD')
        if h['Location']!='https://'+HOST+'/':
            raise RuntimeError('HTTP 跳转目标错误')
    print('验证通过 · 首页 SHA-256',sha256(BUNDLE.read_bytes()).hexdigest())


if __name__=='__main__':
    main()

"""xBoss local workspace. Serve only public assets and same-origin JSON."""
import argparse
import json
import mimetypes
import os
import subprocess
import sys
import traceback
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from . import __version__, analytics, flow, learning, local_ai, ops_api, ops_query, ops_store

STATIC = Path(__file__).resolve().parents[1] / 'static'
XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
_INPUT_LIMITS = {'api/ops/preview': 18 * 1024**2, 'api/ops/meeting/preview': 9 * 1024**2,
                 'api/ops/review/preview': 5 * 1024**2}


def api(method, path, query, body):
    uid = (query.get('uid') or ['anon'])[0] if method == 'GET' else body.get('uid', 'anon')
    if path.startswith('ops/'):
        return ops_api.dispatch(method, path[4:], query, body, uid)
    if method == 'GET':
        if path == 'meta':
            return dict(analytics.sales(path, query), local_sales_only=True, version=__version__, presentation='first-person')
        if path in analytics.PATHS:
            return analytics.sales(path, query)
        if path in ('questions', 'ideas'):
            return flow.home(uid, path)
        if path == 'analysis/preference':
            return learning.preference(uid)
        if path == 'analysis/review':
            return learning.review(query.get('status', ['pending'])[0])
        if path == 'analysis/stats':
            return learning.stats()
        if path == 'chat/catalog':
            return {'voice': {'server_stt': False}}
        if path == 'health':
            meta = ops_store.current()
            sales_only = meta['source'] == 'empty'
            return {'ok': True, 'version': __version__, 'presentation': 'first-person',
                    'module': 'sales' if sales_only else 'operations', 'modules': ['operations', 'sales'],
                    'source': analytics.sales('meta', {})['source'] if sales_only else meta['source'],
                    'demo': meta['demo'], 'month': meta['latest'], 'model': local_ai.status()}
    else:
        if path in ('events', 'ideas/feedback'):
            return learning.events(body)
        if path == 'drill':
            return flow.drill(body)
        if path == 'drill/explain':
            return flow.explain(uid, body)
        if path == 'analysis/follow':
            return flow.follow(uid, body)
        if path == 'analysis/choose':
            return learning.choose(body)
        if path == 'analysis/preference':
            return learning.set_preference(uid, body.get('angle'), '')
        if path == 'analysis/review':
            return learning.verify(body)
        if path == 'analysis/rollback':
            return learning.rollback(body)
        if path == 'chat':
            return ops_query.chat(body)
    raise LookupError('此接口未连接到本地服务')


class Handler(BaseHTTPRequestHandler):
    def reply(self, data, status=200, mime='application/json; charset=utf-8'):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False, allow_nan=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store' if mime.startswith(('application/json','text/csv',XLSX)) else 'no-cache')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'same-origin')
        self.send_header('Content-Security-Policy', "frame-ancestors 'none'; connect-src 'self'; base-uri 'self'; object-src 'none'")
        if mime.startswith('text/csv'):
            filename = 'xBoss-operations' if self.path.startswith('/api/ops/') else 'sales'
            self.send_header('Content-Disposition', f'attachment; filename="{filename}.csv"')
        if mime == XLSX:
            name = 'review-v5' if self.path.startswith('/api/ops/review.xlsx') else (
                'demo' if 'demo=1' in self.path else 'template')
            self.send_header('Content-Disposition', f'attachment; filename="xBoss-{name}.xlsx"')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(data)

    def dispatch(self):
        host = self.headers.get('Host', '')
        port = self.server.server_port
        allowed = {f'127.0.0.1:{port}', f'localhost:{port}'}
        if host not in allowed or self.headers.get('Origin', 'http://' + host) != 'http://' + host:
            return self.reply({'error': '仅支持本机同源访问'}, 403)
        url = urlsplit(self.path)
        path = unquote(url.path).lstrip('/')
        if path.startswith('api/'):
            body = {}
            if self.command == 'POST':
                n = int(self.headers.get('Content-Length', '0'))
                if self.headers.get_content_type() != 'application/json' or not 0 < n <= _INPUT_LIMITS.get(path, 300000):
                    return self.reply({'error': '请提交有效的 JSON'}, 400)
                body = json.loads(self.rfile.read(n))
                if not isinstance(body, dict):
                    raise ValueError('参数应为 JSON 对象')
            data = api('POST' if self.command == 'POST' else 'GET', path[4:],
                       parse_qs(url.query, max_num_fields=200), body)
            if path in ('api/ops/template.xlsx', 'api/ops/review.xlsx'):
                return self.reply(data, mime=XLSX)
            return self.reply(data, mime='text/csv; charset=utf-8' if isinstance(data, bytes) else 'application/json; charset=utf-8')
        if self.command == 'POST':
            return self.reply({'error': '无此操作'}, 405)
        if path == 'samples/partner.xlsx':
            file = STATIC.parent / 'data/samples/伙伴作战地图-演示.xlsx'
        elif path in {'archive/hr-structure-dark.png', 'archive/hr-review-demo.png', 'archive/hr-module.png'}:
            file = STATIC.parents[1] / 'xf-preview' / Path(path).name
            if not file.is_file():
                return self.reply({'error': '历史预览未打包'}, 404)
        else:
            file = (STATIC / (path or 'index.html')).resolve()
            if not file.is_relative_to(STATIC) or not file.is_file():
                return self.reply({'error': '资源不存在'}, 404)
        kind = mimetypes.guess_type(file)[0] or 'application/octet-stream'
        self.reply(file.read_bytes(), mime=kind)

    def do_GET(self):
        try:
            self.dispatch()
        except (ConnectionResetError, BrokenPipeError):
            pass
        except (ValueError, TypeError, OverflowError) as exc:
            self.reply({'error': str(exc)}, HTTPStatus.BAD_REQUEST)
        except LookupError as exc:
            self.reply({'error': str(exc)}, HTTPStatus.NOT_FOUND)
        except Exception:
            traceback.print_exc()
            self.reply({'error': '暂时无法完成请求，请检查本地服务日志。'}, 500)

    do_POST = do_HEAD = do_GET

    def log_message(self, *args):
        # Avoid putting personal queries, local UIDs or customer names in logs.
        pass


def start_model():
    """Start the existing per-user service only on explicit request. Never download or install weights."""
    if local_ai.status()['online']:
        return
    if local_ai.MODEL == 'Qwen4-35B-A3B-FP8' and local_ai.PORT == 8000:
        try:
            subprocess.run(['systemctl', '--user', 'start', '--no-block', 'qwen4-gb10.service'],
                           timeout=6, check=True, capture_output=True)
            print('已请求启动本机 Qwen4 35B，服务就绪后经营页会自动连接。', flush=True)
            return
        except (OSError, subprocess.SubprocessError):
            pass
    print('本机模型尚未就绪，先提供台账与统计分析。', file=sys.stderr, flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='xBoss 本机经营驾驶舱')
    parser.add_argument('--with-model', action='store_true', help='尝试启动已有 qwen4-gb10 用户服务')
    parser.add_argument('--port', type=int, default=int(os.getenv('XBOSS_PORT', '8765')))
    args = parser.parse_args()
    with ThreadingHTTPServer(('127.0.0.1', args.port), Handler) as server:
        os.umask(0o077)
        learning.init()
        if args.with_model:
            start_model()
        # Start sales-only inference on first use of the sales section. This
        # keeps both local generation slots free for the operating brief at launch.
        print(f'xBoss  http://127.0.0.1:{server.server_port}/', flush=True)
        server.serve_forever()

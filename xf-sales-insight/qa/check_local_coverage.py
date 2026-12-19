"""Manual, optional Qwen sweep over the 60 simulated questions.

This intentionally schedules real inference. It never opens the user's store
or assumes every generation will pass validation. Output is JSON Lines so
reviewers can read exactly which hypotheses survived for each question.
"""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
from statistics import median
import sys
from tempfile import TemporaryDirectory
from time import monotonic, sleep


def run():
    with TemporaryDirectory(prefix='xboss-local-sweep-') as folder:
        os.environ['XBOSS_LEARNING_DB'] = str(Path(folder) / 'learning.db')
        os.environ.pop('XBOSS_SALES_CSV', None)
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        from app import learning, local_ai, operations as op

        learning.init()
        info = local_ai.status()
        if not info['online']:
            raise RuntimeError('本机模型未就绪')
        uid = 'coverage'
        feed = op.feed(uid, {})
        assert feed['current']['source'] == 'demo'
        scope = dict(period=feed['period'], office='', revision=feed['current']['revision'])
        questions = [q for q in feed['questions'] if q['available']]
        assert len(questions) == feed['size'] == 60

        def check(q):
            fields = dict(scope, id=q['id'])
            original = op.detail(uid, fields)
            start = monotonic()
            while monotonic() - start < 90:
                reply = op.detail(uid, fields, explain=True)
                if reply['state'] not in ('busy', 'pending'):
                    break
                sleep(.5)
            assert reply['state'] in ('ready', 'fallback'), reply
            assert op.detail(uid, fields) == original
            paths = reply.get('paths', [])
            assert bool(paths) == (reply['state'] == 'ready') and len(paths) <= 2
            for item in paths:
                assert item['hypothesis'].startswith('是否') and item['verify']
                assert not item['related'] or item['related'] in {r['id'] for r in original['related']}
                assert not any(c.isdigit() for c in item['hypothesis'] + item['verify'])
            return dict(id=q['id'], topic=q['topic'], title=q['title'], observation=q['headline'],
                        seconds=reply['seconds'], paths=paths)

        start = monotonic()
        results = []
        with ThreadPoolExecutor(max_workers=2) as pool:
            for r in pool.map(check, questions):
                print(json.dumps(r, ensure_ascii=False), flush=True)
                results.append(r)
        coverage = {n: sum(len(r['paths']) == n for r in results) for n in range(3)}
        assert coverage[1] + coverage[2], '请检查本机推理服务'
        print(json.dumps(dict(model=info['id'], questions=len(results), paths_per_question=coverage,
                              seconds=round(monotonic()-start, 1), median=median(r['seconds'] for r in results)),
                         ensure_ascii=False))


if __name__ == '__main__':
    run()

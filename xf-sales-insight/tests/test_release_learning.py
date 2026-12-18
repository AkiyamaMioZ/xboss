"""Release regressions. All requests use an isolated loopback server or direct local APIs."""
import json
import os
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from app import learning, local_ai, offline, server


FACTS = [
    dict(id='F1', label='本期报告金额', text='8.60 亿', value=860000000),
    dict(id='F2', label='上月金额', text='9.41 亿', value=941000000),
    dict(id='F3', label='环比变动额', text='-8100 万', value=-81000000),
    dict(id='F4', label='环比变化率', text='-8.61%', value=-.0861),
    dict(id='F5', label='设备收入本期占比', text='30.66%', value=.3066),
]
ANSWERS = [
    dict(angle='growth', text='本期报告金额 8.60 亿[F1]，设备收入占比 30.66%[F5]。'),
    dict(angle='risk', text='上月金额 9.41 亿[F2]，环比变化率 -8.61%[F4]。'),
]


def sample(q, uid='reader'):
    return learning.store(uid, {'dim': 'product_name'}, q, FACTS, ANSWERS)


def cast(aid, vote, uid='reader'):
    return learning.choose(dict(uid=uid, id=aid, choice=vote,
                                custom='优先关注设备收入增长机会。' if vote == 'c' else ''))


def wait_for_batch():
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        s = learning.stats()
        if s['runs'] and s['runs'][0]['state'] != 'running':
            return s
        time.sleep(.02)
    raise AssertionError('离线评测没有完成')


class ReleaseLearningTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(patch.dict(os.environ, XBOSS_SALES_CSV='', XBOSS_MODEL=''))
        self.enterContext(patch.object(local_ai, 'generate', side_effect=AssertionError('禁止调用模型')))
        self.enterContext(patch.object(learning, '_DB', Path(tmp.name) / 'release.sqlite'))
        learning.init(learning._DB)

    def test_period_and_metric_binding(self):
        # Every number and citation exists; the sentence uses it for the wrong metric.
        for text in ('本期报告金额 9.41 亿[F2]，应核对订单。', '上月金额为 8.60 亿[F1]。',
                     '环比增长 30.66%[F5]。', '本期金额 -8100 万[F3]。',
                     '本期金额 9.41 亿，上月金额 8.60 亿。'):
            with self.subTest(text):
                self.assertFalse(offline.check(FACTS, ANSWERS, text)[0])
        for text in ('本期报告金额 8.60 亿[F1]、上月金额 9.41 亿[F2]，环比下降 8.61%[F4]。',
                     '上月金额 9.41 亿[F2]本月收入 8.60 亿[F1]，建议跟进增长机会。',
                     '设备收入占比为 30.66%[F5]，本期金额为 86000 万元[F1]。'):
            self.assertTrue(offline.check(FACTS, ANSWERS, text)[0], text)
        equal = [FACTS[0], dict(FACTS[1], text='8.60 亿', value=860000000)]
        base = [dict(angle='growth', text='本期报告金额 8.60 亿。'),
                dict(angle='risk', text='上月金额 8.60 亿。')]
        self.assertTrue(offline.check(equal, base, '')[0])
        self.assertFalse(offline.check(equal, base, '上月金额 8.60 亿[F1]。')[0])

    def test_holdout_matches_served_default_on_ties(self):
        # The old policy already gives the right angle in every case. No improvement.
        for vote, topic in [('a', '增长'), ('b', '风险')]:
            rows = [dict(question=f'项目 {i} 的{topic}如何？', choice=vote, dim='product_name',
                         custom='', facts=json.dumps(FACTS), answers=json.dumps(ANSWERS))
                    for i in range(200)]
            model, report = offline.evaluate(rows, {})
            self.assertEqual(report['ab_baseline'], 1.)
            self.assertEqual(report['ab_candidate'], 1.)
            self.assertIsNone(model)

    def test_http_duplicate_customs_across_tabs(self):
        aids = [sample('相同客户的设备收入？') for _ in range(8)]
        with server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler) as http:
            thread = threading.Thread(target=http.serve_forever, kwargs={'poll_interval': .02})
            thread.start()
            try:
                def send(payload):
                    action, body = payload
                    conn = HTTPConnection('127.0.0.1', http.server_port, timeout=8)
                    try:
                        conn.request('POST', '/api/analysis/' + action, json.dumps(body),
                                     {'Content-Type': 'application/json'})
                        resp = conn.getresponse()
                        return resp.status, json.loads(resp.read())
                    finally:
                        conn.close()
                with ThreadPoolExecutor(max_workers=6) as pool:
                    submissions = [('choose', dict(id=aid, uid='reader', choice='c',
                                                   custom='建议跟进设备的采购进度。')) for aid in aids]
                    decisions = [('review', dict(id=aid, uid='editor', status='verified')) for aid in aids]
                    accepted = list(pool.map(send, submissions * 3))
                    reviewed = list(pool.map(send, decisions * 3))
                for responses in (accepted, reviewed):
                    self.assertEqual(sum(code == 200 for code, _ in responses), len(aids))
                    self.assertEqual(sum(code == 400 for code, _ in responses), 2 * len(aids))
                self.assertEqual(sum(bool(data.get('eligible')) for _, data in reviewed), 1)
                self.assertEqual(learning.stats()['pairs'], 2)
                self.assertEqual(learning.stats()['valid'], 1)
            finally:
                http.shutdown()
                thread.join()

    def _seed_previous(self):
        with learning._db(True) as db:
            db.execute("""INSERT INTO releases(base,state,started,model) VALUES(0,'released',0,?)""",
                       (json.dumps({'angle': -.35}),))

    def test_mixed_batch_nine_questions_and_live_writes(self):
        self._seed_previous()
        def review(aid):
            return learning.verify(dict(id=aid, uid='editor', status='verified'))
        # Nine recurring topics. 30 verified own answers generate 60 pairs but only 30 votes.
        for i in range(200):
            aid = sample(f'第{i%9}类项目的增长情况？', uid=f'u{i}')
            cast(aid, 'a' if i < 170 else 'c', uid=f'u{i}')
            if 170 <= i < 199:
                review(aid)
        stats = learning.stats()
        self.assertEqual((stats['ready'], stats['pairs'], stats['pending']), (199, 228, 1))
        self.assertEqual(len(stats['runs']), 1)
        entered, proceed = threading.Event(), threading.Event()
        evaluate = offline.evaluate
        def pause(rows, reference):
            entered.set()
            if not proceed.wait(10):
                raise TimeoutError()
            return evaluate(rows, reference)
        with patch.object(offline, 'evaluate', side_effect=pause):
            try:
                review(aid)
                self.assertTrue(entered.wait(5))
                self.assertEqual(learning.stats()['version'], 1)
                self.assertEqual(learning.stats()['ready'], 0)
                with self.assertRaisesRegex(ValueError, '等待'):
                    learning.rollback({'uid': 'editor', 'version': 1})
                cast(sample('另一组新数据'), 'a')
                self.assertEqual(learning.stats()['ready'], 1)
            finally:
                proceed.set()
            final = wait_for_batch()
        run = final['runs'][0]
        self.assertEqual(run['state'], 'released', run)
        report = run['report']
        self.assertEqual((report['count'], report['checked'], report['held_questions']), (200, 200, 2))
        self.assertEqual(report['train_pairs'] + report['test_pairs'], 230)
        self.assertEqual((final['version'], final['base'], final['ready']), (2, 1, 1))
        self.assertEqual(learning.preference('new')['angle'], 'growth')
        self.assertEqual(learning.rollback({'uid':'editor','version':2})['version'], 1)
        self.assertEqual(learning.preference('new')['angle'], 'risk')

    def test_exception_keeps_previous_and_restart_releases_stale_lock(self):
        self._seed_previous()
        with patch.object(offline, 'THRESHOLD', 1), patch.object(offline, 'evaluate', side_effect=RuntimeError()):
            with self.assertLogs(level='ERROR'):
                cast(sample('测试异常处理'), 'b')
                failed = wait_for_batch()
        self.assertEqual(failed['version'], 1)
        self.assertEqual(failed['runs'][0]['state'], 'failed')
        aid = sample('单独一条待恢复的反馈')
        cast(aid, 'b')
        with learning._db(True) as db:
            interrupted = db.execute("INSERT INTO releases(base,state,started) VALUES(1,'running',1)").lastrowid
            db.execute("UPDATE analyses SET batch=? WHERE id=?", (interrupted, aid))
        learning.init(learning._DB)
        restored = learning.stats()
        self.assertEqual(restored['runs'][0]['state'], 'interrupted')
        self.assertEqual(restored['version'], 1)
        self.assertEqual(restored['ready'], 1)

    def test_new_year_topic_transfer_and_decay(self):
        now = datetime(2026, 12, 31, 23, 59, 59, tzinfo=timezone(timedelta(hours=8)))
        items = [dict(id='older', dim='rep_office', score=.5), dict(id='new', dim='product_name', score=.5)]
        def score(delta):
            with patch.object(learning, '_now', return_value=now+delta):
                return {r['id']:r['rank_score'] for r in learning.rank('reader', items)}
        with patch.object(learning, '_now', return_value=now):
            learning.events(dict(uid='reader', ctx={'day':'2027-01-03'}, items=[
                dict(kind='drill', item='different-question', dim='product_name')]))
        today = score(timedelta())
        tomorrow = score(timedelta(seconds=1))
        on_limit = score(timedelta(days=120))
        expired = score(timedelta(days=121))
        self.assertEqual(today, expired)
        self.assertGreater(tomorrow['new'], on_limit['new'])
        self.assertGreater(on_limit['new'], today['new'])
        self.assertEqual(today['older'], tomorrow['older'])


if __name__ == '__main__':
    unittest.main()

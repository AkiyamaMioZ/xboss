"""Learning paths are self-contained. Training fixtures live only in TemporaryDirectory."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
import time
import unittest
from unittest.mock import patch

from app import learning as L, offline

FACTS = [
    dict(id="F1", label="本期金额", value=235000000, text="2.35 亿"),
    dict(id="F2", label="环比变化率", value=-.0537, text="-5.37%"),
]
ANSWERS = [
    dict(angle="growth", text="报告金额 2.35 亿[F1]。"),
    dict(angle="risk", text="环比变化 -5.37%[F2]。"),
]


class LearningTests(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.previous = L._DB
        self.db = Path(self.tmp.name) / 'db.sqlite'
        L.init(self.db)

    def tearDown(self):
        L._DB = self.previous
        self.tmp.cleanup()

    def create(self, n, uid='team', reverse=False):
        return L.store(uid, {'dim': 'customer_name', 'title': '客户贡献'},
                       f'第{n}位客户采购变化？', FACTS, ANSWERS[::-1] if reverse else ANSWERS)

    def select(self, aid, choice, text='', uid='team'):
        return L.choose(dict(id=aid, uid=uid, choice=choice, custom=text))

    def wait(self):
        for _ in range(300):
            current = L.stats()
            if current['runs'] and current['runs'][0]['state'] != 'running':
                return current
            time.sleep(.01)
        self.fail('offline worker timeout')

    def test_daily_cutover_and_exposure(self):
        before = datetime(2026, 12, 18, 14)
        candidates = [dict(id='a', dim='product_name', score=.51), dict(id='b', dim='customer_name', score=.50)]
        def ids(user):
            return [row['id'] for row in L.rank(user, candidates)]
        with patch.object(L, '_now', return_value=before):
            L.events(dict(uid='p', items=[dict(kind=k, item='b', dim='customer_name')
                                         for k in ('expose','click','drill','ask')]))
            L.events(dict(uid='q', items=[dict(kind='exposure', item='a', dim='product_name')] * 10))
            self.assertEqual(ids('p'), ['a','b'])
            self.assertEqual(ids('q'), ['a','b'])
        with patch.object(L, '_now', return_value=datetime(2026,12,19,0,1)):
            self.assertEqual(ids('p'), ['b','a'])
            self.assertEqual(ids('q'), ['b','a'])
            self.assertEqual(ids('new'), ['a','b'])
        with patch.object(L, '_now', return_value=datetime(2027,12,19)):
            self.assertEqual(ids('p'), ['a','b'])

    def test_access_explicit_and_duplicate(self):
        original = self.create(10, reverse=True)
        self.assertEqual(L.lookup('team', original)['answers'][0]['angle'], 'risk')
        with self.assertRaises(ValueError):
            self.select(original, 'b', uid='other')
        self.assertTrue(self.select(original, 'a')['eligible'])
        self.assertEqual(L.preference('team')['angle'], 'risk')
        self.assertEqual(L.preference('other')['source'], 'default')
        with self.assertRaises(ValueError):
            self.select(original, 'a')
        # Same facts and prompt in another order do not make a second independent vote.
        self.assertFalse(self.select(self.create(10), 'b')['eligible'])
        self.assertEqual(L.stats()['valid'], 1)
        L.set_preference('team', 'growth', '先看增长')
        L.init(self.db)
        self.assertEqual(L.preference('team')['angle'], 'growth')
        self.assertEqual(L.set_preference('team', '', '')['source'], 'history')
        self.select(self.create(11), 'none')
        self.assertEqual(L.stats()['neither'], 1)
        self.assertEqual(L.stats()['pairs'], 1)

    def test_concurrent_replay(self):
        original = self.create(1)
        def choose_once(_):
            try:
                self.select(original, 'b')
                return True
            except ValueError:
                return False
        with ThreadPoolExecutor(max_workers=6) as pool:
            self.assertEqual(sum(pool.map(choose_once, range(10))), 1)
        self.assertEqual(L.stats()['valid'], 1)

    def test_custom_approval_and_numerical_checks(self):
        aid = self.create(1)
        with self.assertRaises(ValueError):
            self.select(aid, 'c', '好')
        self.select(aid, 'c', '本期金额 2.35 亿元，建议核对订单。')
        self.assertEqual(L.stats()['valid'], 0)
        self.assertEqual(len(L.review('pending')['items']), 1)
        self.assertTrue(L.verify(dict(uid='editor', id=aid, status='verified'))['eligible'])
        with self.assertRaises(ValueError):
            L.verify(dict(uid='editor', id=aid, status='rejected'))
        self.assertEqual(L.stats()['pairs'], 2)
        self.assertEqual(L.stats()['valid'], 1)
        b = self.create(2)
        self.select(b, 'none', '仍需比较季节性的影响。')
        L.verify(dict(uid='editor', id=b, status='rejected'))
        self.assertEqual(len(L.review('rejected')['items']), 1)
        c = self.create(3)
        self.select(c, 'c', '金额增加 999 亿元，不用再查。')
        self.assertFalse(L.verify(dict(uid='editor', id=c, status='verified'))['eligible'])
        self.assertEqual(L.stats()['pairs'], 2)
        for text in ('本期金额 2.35 万元', '本期金额 2.35 亿元[F9]', '环比变动 5.37%',
                     '本期金额 2.35 亿[F2]', '同比下降 5.37%', '环比增长 -5.37%'):
            self.assertFalse(offline.check(FACTS, ANSWERS, text)[0])
        self.assertTrue(offline.check(FACTS, ANSWERS, '环比下降了 5.37%[F2]。')[0])

    def test_custom_two_pairs_one_independent_vote(self):
        aid = self.create(6)
        self.select(aid, 'c', '环比下降了 5.37%，需跟进客户流失。')
        L.verify(dict(uid='editor', id=aid, status='verified'))
        self.assertEqual(L.stats()['ready'], 1)
        with L._db() as cx:
            row = cx.execute('SELECT * FROM analyses WHERE id=?', (aid,)).fetchone()
        pairs = list(offline._pairs(row))
        self.assertEqual(len(pairs), 2)
        self.assertEqual(sum(w for _, w in pairs), 1.)
        self.assertEqual([pair['custom'] for pair, _ in pairs], [1., 1.])

    def test_bad_batch_fails_without_publishing(self):
        with patch.object(offline, 'THRESHOLD', 12):
            for i in range(11):
                self.select(self.create(i), 'a')
            # Simulate a previously accepted record corrupted on disk after collection.
            with L._db(True) as cx:
                cx.execute("UPDATE analyses SET answers=replace(answers, '2.35', '920.35') WHERE id=1")
            self.select(self.create(11), 'a')
            final = self.wait()
        self.assertEqual(final['version'], 0)
        self.assertEqual(final['runs'][0]['report']['checked'], 11)
        self.assertEqual(final['runs'][0]['state'], 'rejected')

    def test_200_independent_publish_lock_and_rollback(self):
        # Alternate positions, always prefer the risk answer. Position alone can't win.
        def vote(n):
            self.select(self.create(n, reverse=bool(n % 2)), 'a' if n % 2 else 'b')
        for i in range(199):
            vote(i)
        self.assertEqual(L.stats()['ready'], 199)
        self.assertEqual(L.stats()['runs'], [])
        vote(199)
        vote(200)
        final = self.wait()
        self.assertEqual(final['ready'], 1)
        self.assertEqual(final['version'], 1)
        run = final['runs'][0]
        self.assertEqual(run['state'], 'released')
        self.assertEqual(run['report']['checked'], 200)
        self.assertEqual(run['report']['held_questions'], 40)
        self.assertEqual(run['report']['ab_candidate'], 1.)
        self.assertEqual(L.preference('fresh')['angle'], 'risk')
        with self.assertRaises(ValueError):
            L.rollback({'uid':'editor', 'version': 0})
        self.assertEqual(L.rollback({'uid':'editor','version':1})['version'], 0)
        self.assertEqual(L.preference('fresh')['angle'], '')
        self.assertEqual(L.stats()['pairs'], 201)

    def test_no_identical_question_leakage(self):
        with patch.object(offline, 'THRESHOLD', 12):
            for n in range(12):
                uid = f'user{n}'
                self.select(self.create(1,uid=uid), 'a', uid=uid)
            final = self.wait()
        self.assertEqual(final['version'], 0)
        self.assertEqual(final['runs'][0]['state'], 'rejected')


if __name__ == '__main__':
    unittest.main()

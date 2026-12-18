"""Offline integration checks without calling any model or touching user feedback."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from app import analytics, learning, local_ai, flow
from app.server import api


class FlowChecks(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        path = learning._DB
        self.addCleanup(setattr, learning, '_DB', path)
        env = patch.dict(os.environ, XBOSS_SALES_CSV='')
        env.start()
        self.addCleanup(env.stop)
        learning.init(Path(self.tmp.name) / 'feedback.db')
        self.signal = analytics.candidates()[0]

    def test_invalid_rewrites_fall_back(self):
        for wrong in ['哪个产品拖累了上月收入？', '哪个产品拖累了本月毛利？',
                      '哪个产品贡献了本月收入？', '哪个产品拖累了本月收入3亿？']:
            with patch.object(local_ai, 'generate', return_value={'questions':[wrong]}):
                self.assertFalse(local_ai.questions([self.signal]))
        with patch.object(local_ai,'generate',return_value={'questions':[self.signal['text']]}):
            self.assertEqual(local_ai.questions([self.signal])[self.signal['id']], self.signal['text'])

    def test_local_grounding(self):
        d = flow.drill({'subject': self.signal['subject']})
        raw = analytics.answers(d)
        prefs = {'angle':'risk'}
        for wrong in ['建议按同比继续核对下滑的具体客户。','建议核对合同额是否达到10亿元。']:
            with patch.object(local_ai,'generate',return_value={'risk':wrong,'growth':'建议复核新增订单的客户集中度。'}):
                self.assertEqual(local_ai.interpret(d,'',raw,prefs), (raw,'本地统计规则'))
        with self.assertRaisesRegex(ValueError, '数据已更新'):
            flow.drill({'subject':dict(d['subject'],revision='old')})

    @patch.object(local_ai,'generate',return_value={})
    def test_full_path_with_optional_feedback(self, _):
        def send(path, **payload):
            return api('POST',path,{},dict(uid='tester',**payload))

        d = send('drill',subject=self.signal['subject'])
        a = send('drill/explain',subject=d['subject'])
        self.assertEqual(a['provider'], '本地统计规则')
        self.assertEqual(a['answers'][0]['angle'], 'risk')
        self.assertEqual(d['facts'],learning.lookup('tester',a['id'])['facts'])
        send('analysis/follow', id=a['id'], text='以后先看增长')
        s = send('analysis/follow',id=a['id'],text='再看哪些客户采购减少了？')['subject']
        self.assertEqual(s['group'],'customer_name')
        self.assertEqual(s['filters'],d['subject']['filters'])
        b = send('drill/explain',subject=s)
        self.assertEqual(b['answers'][0]['angle'],'growth')
        self.assertTrue(send('analysis/choose',id=b['id'],choice='b')['eligible'])
        self.assertEqual(learning.preference('tester')['angle'],'growth')
        send('analysis/choose',id=a['id'],choice='c',custom='建议核对存储项目延期的实际影响。')
        self.assertEqual(learning.stats()['pairs'],1)
        self.assertTrue(send('analysis/review',id=a['id'],status='verified')['eligible'])
        self.assertEqual(learning.stats()['pairs'],3)
        self.assertEqual(learning.stats()['valid'],2)

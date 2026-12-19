"""The manager's Excel picks may change only the confirmed personal recommendations."""
from base64 import b64encode
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, ZipFile

from app import learning, operations, ops_api, ops_review, ops_store


def workbook(mods=None, hidden=False):
    """Use the real template. Alter only the given cells in a disposable in-memory copy."""
    buf = BytesIO()
    with ZipFile(ops_review._TEMPLATE) as template, ZipFile(buf, 'w', ZIP_DEFLATED) as result:
        for n in template.namelist():
            value = template.read(n)
            if n == 'xl/workbook.xml' and hidden:
                root = ET.fromstring(value)
                root.find(".//{*}sheet[@name='问题清单']").set('state', 'hidden')
                value = ET.tostring(root, encoding='utf-8')
            for i, cells in (mods or {}).items():
                if n != f'xl/worksheets/sheet{i}.xml':
                    continue
                sheet = ET.fromstring(value)
                ns = '{' + ops_review.ops_io._NS + '}'
                for key, text in cells.items():
                    row = sheet.find(f".//{{*}}row[@r='{key[1:]}']")
                    cell = row.find(f"{{*}}c[@r='{key}']")
                    if cell is None:
                        cell = ET.SubElement(row, ns + 'c')
                    cell.clear()
                    cell.attrib.update(r=key, t='str')
                    if text.startswith('='):
                        ET.SubElement(cell, ns + 'f').text = text[1:]
                        text = '优先'
                    ET.SubElement(cell, ns + 'v').text = text
                value = ET.tostring(sheet, encoding='utf-8')
            result.writestr(n, value)
    return {'name': '意见.XLSX', 'base64': b64encode(buf.getvalue()).decode()}


class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.root = self.enterContext(TemporaryDirectory())
        self.enterContext(patch.object(learning, '_DB', Path(self.root) / 'feedback.sqlite'))
        self.enterContext(patch.dict('os.environ', XBOSS_SALES_CSV=''))
        learning.init(learning._DB)
        self.user = 'reviewer'
        self.pair = 'project_delay.ar_projects'

    def get(self, uid=None):
        return ops_api.dispatch('GET', 'review', {}, {}, uid or self.user)['current']

    def submit(self, changes, uid=None):
        return ops_api.dispatch('POST', 'review/apply', {}, {'changes': changes}, uid or self.user)

    def preview(self, file):
        return ops_api.dispatch('POST', 'review/preview', {}, {'file': file}, self.user)

    def test_shipped_workbook_covers_every_current_title_and_contains_no_initial_preferences(self):
        data = ops_api.dispatch('GET', 'review.xlsx', {}, {}, self.user)
        self.assertEqual(data, ops_review._TEMPLATE.read_bytes())
        vote = self.preview({'name': 'test.xlsx', 'base64': b64encode(data).decode()})
        self.assertEqual(vote, dict(changes=[], current=[], unchanged=0, ignored=69))
        self.assertFalse(self.get())

    def test_choose_subset_ignore_people_notes_amounts_and_replay(self):
        meta = ops_store.current()
        old = operations.feed(self.user, {})
        raw = workbook({2: {'E6': '模拟余额987654321元', 'G6': '优先', 'H6': '人名占位甲', 'I6': '备注不外传',
                            'G9': '暂缓', 'G65': '保留', 'G52': '待补充'},
                        3: {'I7': '优先', 'I10': '暂缓', 'K10': '不属于经营事实'}})
        result = self.preview(raw)
        self.assertEqual({r['code'] for r in result['changes']}, {'Q01', 'Q04', 'L02', 'L05'})
        self.assertEqual(result['ignored'], 65)
        self.assertFalse(self.get())
        chosen = [r for r in result['changes'] if r['code'] != 'Q04']
        saved = self.submit(chosen)
        self.assertEqual(saved['count'], 3)
        self.assertFalse(self.get('other'))
        self.assertEqual(ops_store.current(), meta)
        now = operations.feed(self.user, {})
        self.assertEqual(now['indicators'], old['indicators'])
        self.assertIn('budget_acceleration', now['ordered'])
        self.assertEqual(now['connections'][0]['key'], self.pair)
        self.assertTrue(now['connections'][0]['preferred'])
        self.assertEqual(operations.feed('other', {})['connections'], old['connections'])
        again = self.preview(raw)
        self.assertEqual((again['unchanged'], len(again['changes'])), (3, 1))
        for secret in ('人名占位甲', '备注不外传', '不属于经营事实', '模拟余额987654321元'):
            self.assertNotIn(secret, str((saved, result, again)))
            self.assertNotIn(secret.encode(), learning._DB.read_bytes())
        self.assertEqual(self.submit(self.get())['current'], [])
        self.assertEqual(operations.feed(self.user, {})['connections'], old['connections'])

    def test_sorting_by_code_and_invalid_rows_do_not_produce_silent_changes(self):
        a, b = [ops_review._BOOK[c][2] for c in ('Q01', 'Q02')]
        rows = self.preview(workbook({2: {'B6': 'Q02', 'D6': b, 'G6': '暂缓', 'B7': 'Q01', 'D7': a}}))
        self.assertEqual(rows['changes'][0]['id'], 'budget_room')
        for cells in ({'B6': 'Q02'}, {'B7': 'Q01'}, {'D6': '已改写的问题'}, {'G6': '未决定'},
                      {'G6': '="优先"'}, {'E5': '评审意见'}):
            with self.subTest(cells):
                with self.assertRaises(ValueError):
                    self.preview(workbook({2: cells}))
        with self.assertRaisesRegex(ValueError, '隐藏'):
            self.preview(workbook(hidden=True))
        for file in (None, {'name': 'x.xlsm', 'base64': 'c3M='}, {'name': 'x.xlsx', 'base64': '???'},
                     {'name': 'x.xlsx', 'base64': 'c3M='}, {'name': 'x.xlsx', 'base64': 'a' * (4 * 1024**2 + 1)}):
            with self.assertRaises(ValueError):
                self.preview(file)
        self.assertFalse(self.get())

    def test_optimistic_validation_is_atomic(self):
        preview = self.preview(workbook({2: {'G6': '优先', 'G9': '暂缓'}}))
        first, last = preview['changes']
        operations.focus(self.user, {'id': last['id'], 'state': 'watch'})
        with self.assertRaisesRegex(ValueError, '已变更'):
            self.submit([first, last])
        self.assertEqual([r['id'] for r in self.get()], [last['id']])
        for invalid in ([], None, [first] * 2, [first, dict(first, id='invalid')],
                        [dict(first, state='on')], [dict(first, state='')], [dict(first, id=[])], [None]):
            with self.assertRaises(ValueError):
                self.submit(invalid)
        self.assertEqual(len(self.get()), 1)

    def test_watch_pair_respects_muted_topics_and_never_synthesizes_a_hit(self):
        raw = workbook({3: {'I7': '优先', 'I9': '优先'}})  # only L02 has evidence this month
        self.submit(self.preview(raw)['changes'])
        feed = operations.feed(self.user, {})
        link = feed['connections'][0]
        self.assertEqual(link['key'], self.pair)
        self.assertFalse(any(p['key'] == 'ar_cash.ar_age' for p in feed['connections']))
        with patch.object(operations.ops_ai, 'job', return_value={}) as job:
            operations.brief(self.user, {})
            self.assertEqual([p['key'] for p in job.call_args.args[-2]], [self.pair])
            self.assertIsNone(job.call_args.args[-1])
        operations.focus(self.user, {'id': link['next'], 'state': 'mute'})
        self.assertNotIn(self.pair, [p['key'] for p in operations.feed(self.user, {})['connections']])
        self.assertEqual(operations.linked({})['cases'][1]['count'], 1)
        d = operations.detail(self.user, dict(office=link['office'], id=link['first'], also=link['next']))
        self.assertEqual(d['discovery']['key'], self.pair)
        self.assertIsNone(operations.detail(self.user, dict(office='北京代表处', id=link['first'],
                                                            also=link['next']))['discovery'])


if __name__ == '__main__':
    unittest.main()

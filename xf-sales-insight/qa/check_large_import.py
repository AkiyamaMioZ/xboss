"""Smoke-test a 48,000-row regular work book expressed as CSV. No client data or model."""
from base64 import b64encode
import csv
from io import StringIO
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from time import perf_counter

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def payload(name, headers, rows):
    output = StringIO()
    writer = csv.writer(output)
    writer.writerow(headers.split())
    writer.writerows(rows)
    return {'name': name + '.csv', 'base64': b64encode(output.getvalue().encode()).decode()}


def data():
    periods = [str(y * 100 + m) for y in (2025, 2026) for m in range(1, 13)]
    offices = [f'模拟{n:03d}区' for n in range(50)]
    yield payload('月度经营', '会计期 代表处 收入 费用预算 实际费用 差旅费 订货 回款 订货目标 收入目标 回款目标 毛利额',
                  ((p, o, 170000 + i, 8000, 7500 + i * 100, 2300, 185000, 154321, 185000, 185000, 184000, 31000)
                   for p in periods for i, o in enumerate(offices)))
    yield payload('重点项目', '会计期 代表处 固定码 项目名称 阶段 完成度 计划完成日 最后推进日 风险',
                  ((p, o, f'D-{i:02d}-{j:02d}', '综合方案', '交付', '85%', '2026-09-05', '2025-01-01',
                    '待补交付材料' if j % 4 == 0 else '')
                   for p in periods for i, o in enumerate(offices) for j in range(20)))
    yield payload('重点应收', '会计期 代表处 单据号 应收原值 累计已收 到期日 关联固定码',
                  ((p, o, f'F-{i:02d}-{j:02d}', '999.15', '211.12', '2026-08-01', f'D-{i:02d}-{j:02d}')
                   for p in periods for i, o in enumerate(offices) for j in range(19)))


def run(path):
    os.environ['XBOSS_MODEL'] = ''
    os.environ['XBOSS_LEARNING_DB'] = str(path / 'qa.db')
    os.environ.pop('XBOSS_SALES_CSV', None)
    from app import learning, ops_store as store, operations as op, ops_query as ask
    learning.init()
    files = list(data())
    start = perf_counter()

    def timepoint(text):
        nonlocal start
        now = perf_counter()
        print(text, f'{now - start:.3f}s')
        start = now

    proposal = store.preview({'files': files})
    assert proposal['ok'] and not proposal['demo'], proposal['errors'][:3]
    assert proposal['counts'] == dict(ledger=1200, projects=24000, receivables=22800), proposal['counts']
    assert len(proposal['offices']) == 50 and len(proposal['periods']) == 24
    timepoint('PASS 三表共 48,000 行，24 个月 50 个区域，预览核对')
    meta = store.commit({'token': proposal['token']})['current']
    timepoint('PASS 确认新版本')
    scope = dict(period='202612', revision=meta['revision'])
    f = op.feed('scale', scope)
    assert f['size'] == 60 and f['available'] > 40, f['available']
    timepoint('PASS 首次推荐及同月核查')
    for _ in range(3):
        assert op.feed('scale', scope) == f
    timepoint('PASS 再次读取三次')
    key = 'ar_projects'
    q = op.detail('scale', dict(scope, id=key))['question']
    assert q['available'] and q['table']['count'] == 950 and len(q['table']['rows']) <= 40
    r = op.evidence(dict(scope, id=key, source='result', limit='30', offset='930'))
    assert len(r['rows']) == 20 and r['count'] == 950
    e = op.evidence(dict(scope, id=key, source='result'), export=True)
    assert len(e.decode('utf-8-sig').splitlines()) == 951
    timepoint('PASS 950 组项目逾期，尾页与全量导出')
    one = ask.query('scale', dict(scope, text='请查D-47-12这个项目'))
    assert one['office'] == '模拟047区' and '788.03元' in one['record'], one
    timepoint('PASS 通过业务键关联应收原值、累计实收与未收余额')


if __name__ == '__main__':
    with TemporaryDirectory() as folder:
        run(Path(folder))

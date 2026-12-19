"""可重复的经营口语验收。使用内置演示与临时库，独立于语言模型。"""
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import learning, local_ai, operations, ops_catalog, ops_monitor, ops_query


CLARIFICATIONS = [
    '本月收入比10月份多了多少','上个月订货多少，这个月回款多少','2025年2月回款和2026年2月回款分别多少',
          '今年前三季度费用多少','本周实际支出多少','北京和上海谁回款多','北京以外的代表处收入有多少',
          '回款多少，只看沈阳','只看北京分公司','按客户查回款','按项目统计收入','差旅费超预算多少',
          '今天销售回款了多少','资金预计什么时候到账','差旅费单项预算多少','逾期超过30天又超过20万的客户有哪些',
          '逾期30到90天的单据列一下','回款合计超过100000.00的客户有哪些','本月按省份说一下收入缺口',
          '10月收入和9月回款','本月收入比上月回款多了多少','202610与202611的同月联看',
          '安庆同月联看','同月联看安庆','广州和南京同月联看','北京以外的代表处同月联看',
          '本月收入达标还超预算的是谁','哪些代表处未超预算但收入未达标','订货未达标且回款连续落后收入怎么办',
          '本月回款未达标还有哪些长期逾期款','回款达标但没有长期逾期的代表处',
          '订货没达标但回款达标的代表处','回款超过收入却有逾期的有哪些代表处',
          '收入同比环比均上涨，从达标转为未达标，还差多少？']

ANSWERS = [
 ('可用预算多少',['69,424,568.26']),('本月总体回款达成率是多少',['93.97%']),('本月营收目标是多少',['883,002,519.56']),
 ('上月回款多少',['815,762,530.07']),('过去三个月回款合计多少',['2,591,926,368.37']),('最近三个月平均回款多少',['863,975,456.12']),
 ('本月回款同比增长多少',['60,742,212.98']),('与上月相比回款增加多少',['35,809,499.23']),('去年同期回款多少',['719,210,817.86']),
 ('本月回款环比增长率是多少',['-4.39%']),('本期收入同比、环比各是多少',['-8.60%','5.74%']),
 ('北京2025年四月回款多少',['94,205,581.57']),('回款离目标还差多少',['50,069,337.55']),('订货差目标多少',['24,137,291.67']),
 ('收入和回款还各差多少才能达标',['50,069,337.55','23,130,267.56']),('收入比回款多了多少',['7,991.92万元']),
 ('本月营收目标和实际各是多少',['883,002,519.56','859,872,252.00']),('202611应收逾期超过100000元的有几笔',['14笔']),
 ('本月逾期余额超过1000000.00元的单据有哪些',['8笔']),('逾期超30天的余额有多少',['6笔','3,569,580.00']),
 ('本月超过120天的逾期单据还有几笔',['2笔']),('本月逾期超202611元的应收有几笔',['13笔']),
 ('本月未完成的项目里至少30天没有推进的有哪些',['8个']),
 ('本月收入目标达成率不到八成的是哪些代表处',['北京代表处','深圳代表处']),
 ('本月收入回款比上月分别增长多少',['-8.60%','-4.39%']),('本月收入和费用比上月分别增长多少',['-8.60%','12.29%']),
 ('近三个月毛利率',['28.73%']),('近三个月费用率',['7.41%']),('近三个月差旅占比',['20.68%']),
 ('北京代表处费用超预算且收入不达标',['349.21万元','7,017.96万元']),
 ('哪些代表处订货收入回款都未达标',['三项落后']),
 ('AI-024本月进度怎么样',['AI-024','85%']),('2026年10月AI-024进度怎么样',['AI-024','82%'])]

FOLLOWUPS = [
 ('北京2025年4月回款多少|环比呢|上月呢|收入呢|深圳呢|那2026年8月呢|同比呢',('202608','深圳代表处','revenue','1.34%')),
 ('2026年7月北京预算多少|回款多少|深圳的呢|上月呢',('202606','深圳代表处','cash','102,738,708.39')),
 ('AI-040这个项目怎么样|这个项目有逾期款吗',('202611','深圳代表处','AI-040','AI-040')),
 ('AI-024的进度|上月呢',('202610','深圳代表处','AI-024','82%')),
 ('本月逾期超过30天的有几笔|改为60天呢',('202611',None,'ar_days','60天')),
 ('北京202610回款多少|换成最近三个月',('202610','北京代表处','cash','402,884,253.35')),
 ('北京本月回款多少钱|去年的同期呢',('202511','北京代表处','cash','102,063,003.05')),
 ('北京本月收入多少|上月呢|这个月呢',('202611','北京代表处','revenue','68,397,269.00')),
 ('近三个月毛利率|只看单月|上月呢|这个月呢',('202611',None,'gross_profit,revenue','28.56%')),
 ('同月联看|上月呢|北京呢',('202610','北京代表处','links','1 家同时触发')),
 ('哪些代表处超预算还收入不达标|上月呢|这个月呢|北京呢',
  ('202611','北京代表处','budget_pressure.kpi_gap','7,017.96万元')),
 ('北京的上月回款是多少|跟上期比呢',('202610','北京代表处','cash','较上月'))]


def check():
    uid = 'management-qa'
    titles = [(q['id'], q['title'], '') for q in ops_catalog.catalog()]
    titles += [(k, v, '北京代表处') for k, v in ops_catalog.SINGLE_OFFICE_TITLES.items()]
    for key, text, office in titles:
        result = ops_query.query(uid, dict(text=text, office=office))
        assert result.get('id') == key and result.get('office') == office, (text, result)
    linked = operations.linked({'period': '202611'})['cases']
    for case in linked:
        result = ops_query.query(uid, dict(text=case['question'], period='202611'))
        assert result.get('mode') == 'links' and result.get('source') == case['key'], (case['key'], result)
        assert f"{case['count']} 家同时触发" in result['direct']
        for row in case['matches'][:5]:
            assert all(f['headline'] in result['direct'] for f in row['facts']), result
    rules = ops_monitor.catalog()
    for rule in rules:
        result = ops_query.query(uid, dict(text=rule['example']))
        assert result.get('rule') == rule['id'] and result.get('mode') == 'alerts', (rule, result)
    for text in CLARIFICATIONS:
        try:
            result = ops_query.query(uid, dict(text=text))
        except ValueError as exc:
            assert str(exc), text
            continue
        assert result.get('type') == 'clarify', (text, result)
    for text, expected in ANSWERS:
        result = ops_query.query(uid, dict(text=text))
        reply = (result['key'] + ' ' + result['record'] if result.get('key')
                 else result.get('direct') or result.get('headline') or '')
        assert all(part in reply for part in expected), (text, reply, expected)
    for conversation, expected in FOLLOWUPS:
        prev = None
        for text in conversation.split('|'):
            body = {'uid': uid, 'context': {'page': 'insights.html', 'page_state': {'period': '202611'}},
                    'previous': prev, 'messages': [{'role': 'user', 'content': text}]}
            response = ops_query.chat(body)
            assert response.get('ops_context'), (text, response)
            prev = response['ops_context']
        key = prev.get('metric') or prev.get('key') or prev.get('rule') or prev.get('id') or prev.get('source') or prev.get('mode')
        assert (prev.get('period'), prev.get('office'), key) == expected[:3], (conversation, prev, expected)
        assert expected[3] in response['reply'], (conversation, response, expected)
    total = len(titles) + len(linked) + len(rules) + len(CLARIFICATIONS) + len(ANSWERS) + len(FOLLOWUPS)
    print(f'PASS {total} 项。{len(titles)} 个标题，{len(linked)} 组联看，{len(rules)} 条个人提醒，{len(CLARIFICATIONS)} 次澄清，'
          f'{len(ANSWERS)} 个金额和实体问题，{len(FOLLOWUPS)} 组多轮追问。')


if __name__ == '__main__':
    with TemporaryDirectory() as folder, patch.dict(os.environ, XBOSS_SALES_CSV=''), patch.object(local_ai, 'MODEL', ''):
        learning.init(Path(folder) / 'qa.sqlite')
        check()

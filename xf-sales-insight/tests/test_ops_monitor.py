"""个人提醒的比较语义、覆盖范围和月末边界。全部使用内存构造的数据。"""
from copy import deepcopy
from datetime import date, timedelta
import json
import unittest

from app import ops_catalog, ops_engine, ops_monitor as monitor, ops_store


MONTH = '202402'
END = date(2024, 2, 29)


def ago(days):
    return (END - timedelta(days=days)).isoformat()


def ar(key, days, amount=1000000, paid=0, office='东区', period=MONTH):
    return dict(invoice=key, period=period, office=office, amount=amount, paid=paid,
                due=ago(days) if days is not None else None)


def project(key, stage='交付', delay=30, idle=30):
    return dict(code=key, period=MONTH, office='甲', stage=stage,
                plan_date=ago(delay) if delay is not None else None,
                updated=ago(idle) if idle is not None else None)


def ledger(office, **fields):
    return dict(period=MONTH, office=office, **fields)


def report(snapshot, rule, op, value, office=''):
    return monitor.evaluate(snapshot, MONTH, office, dict(rule=rule, op=op, value=value))


def keys(result):
    return [r['key'] for r in result['rows']]


class LanguageTests(unittest.TestCase):
    def test_examples_and_definitions_are_consistent_and_fresh(self):
        catalog = monitor.catalog()
        self.assertEqual(len({it['id'] for it in catalog}), 8)
        for item in catalog:
            parsed = monitor.parse(item['example'])
            self.assertEqual(parsed, dict(rule=item['id'], op=item['defaultOp'], value=item['defaultValue']))
            self.assertIn(parsed['op'], item['operators'])
            self.assertIn(item['source'], ('ledger', 'projects', 'receivables'))
            self.assertIn(item['unit'], ('天', '万元', '%'))
        catalog[0]['operators'].clear()
        self.assertEqual(set(monitor.catalog()[0]['operators']), {'gt', 'gte', 'lt', 'lte'})

    def test_normalize_is_a_whitelist_and_canonicalizes_without_rounding(self):
        self.assertEqual(monitor.normalize(dict(rule='ar_days', op='lte', value=' ００７.０ ', office='沪',
                                                title='忽略', source='projects', unit='元')),
                         dict(rule='ar_days', op='lte', value='7'))
        self.assertEqual(monitor.normalize(dict(rule='ar_balance', op='gt', value='.000001'))['value'], '0.000001')
        self.assertEqual(monitor.normalize(dict(rule='ar_balance', op='gt', value=0.000001))['value'], '0.000001')
        self.assertEqual(monitor.normalize(dict(rule='cash_rate', op='gte', value=120.5))['value'], '120.5')
        for data in [None, [], {}, dict(rule=[], op='lt', value=8), dict(rule='undefined', op='lt', value=8),
                     dict(rule='ar_balance', op='lte', value='0.0000009'), dict(rule='ar_days', op='gt', value=1.5),
                     dict(rule='ar_days', op='gt', value=10**99), dict(rule='cash_rate', op='lt', value='0.0000001'),
                     dict(rule='ar_days', op='eq', value=30), dict(rule='ar_days', op=[], value=30)]:
            with self.subTest(data=data), self.assertRaises(ValueError):
                monitor.normalize(data)
        for value in (True, False, '', None, '1e2', 'NaN', float('nan'), float('inf'), -1, '30天', '1,0', [], {}):
            with self.subTest(value=value), self.assertRaises(ValueError):
                monitor.normalize(dict(rule='ar_days', op='gt', value=value))

    def test_spoken_and_symbolic_conditions(self):
        examples = [
            ('北京代表处哪些应收逾期超过30天？', 'ar_days', 'gt', '30'),
            ('2026年11月，哪些应收逾期三十五天及以上？', 'ar_days', 'gte', '35'),
            ('应收单据逾期天数少于九十日', 'ar_days', 'lt', '90'),
            ('逾期超过9.0天的余额有多大？', 'ar_days', 'gt', '9'),
            ('逾期不超过45天的单据', 'ar_days', 'lte', '45'),
            ('逾期单据余额大于10,000.01元', 'ar_balance', 'gt', '1.000001'),
            ('逾期欠款不低于两百万元', 'ar_balance', 'gte', '200'),
            ('应收逾期余额>=2.50千元', 'ar_balance', 'gte', '0.25'),
            ('哪些单据逾期余额超过0.01亿？', 'ar_balance', 'gt', '100'),
            ('固定码项目延期至少两天', 'project_delay', 'gte', '2'),
            ('哪些项目超期不满七天', 'project_delay', 'lt', '7'),
            ('有哪些项目超过三十天没有推进', 'project_idle', 'gt', '30'),
            ('哪些项目满30天没有推进？', 'project_idle', 'gte', '30'),
            ('项目未推进天数≤30天', 'project_idle', 'lte', '30'),
            ('哪些代表处费用超预算50万以上', 'expense_overrun', 'gte', '50'),
            ('费用比预算高出一千五百元', 'expense_overrun', 'gt', '0.15'),
            ('哪些代表处费用超预算超过3.55万？', 'expense_overrun', 'gt', '3.55'),
            ('收入完成率不足８５％', 'revenue_rate', 'lt', '85'),
            ('收入完成率比85%低的代表处', 'revenue_rate', 'lt', '85'),
            ('收入低于目标的85%', 'revenue_rate', 'lt', '85'),
            ('哪些代表处收入目标达成率低于百分之八十五点五？', 'revenue_rate', 'lt', '85.5'),
            ('回款达成率不到八成五', 'cash_rate', 'lt', '85'),
            ('回款达成率高于百分之百', 'cash_rate', 'gt', '100'),
            ('订单完成率不低于 １００％', 'orders_rate', 'gte', '100'),
            ('订货目标达成率在95%以下', 'orders_rate', 'lte', '95'),
        ]
        for text, key, op, value in examples:
            with self.subTest(text=text):
                self.assertEqual(monitor.parse(text), dict(rule=key, op=op, value=value))

    def test_no_interception_of_question_catalog_amounts_or_identifiers(self):
        titles = [q['title'] for q in ops_catalog.catalog()] + list(ops_catalog.SINGLE_OFFICE_TITLES.values())
        for text in [*titles, '查看AI-011固定码项目', '应收余额多少？', '逾期多久了', '差旅费是多少',
                     '今年11月收入多少', '本月收入低于目标吗', '未来30天内到期的应收',
                     '哪些代表处上月回款低于收入', '费用是否超支', '11月有哪些项目停滞', '还差多少订货',
                     '有没有逾期单据至今一分未收', '有多少逾期款一分钱都没收到']:
            with self.subTest(text=text):
                self.assertIsNone(monitor.parse(text))

    def test_ambiguous_or_unsupported_is_never_silently_routed_to_a_fixed_question(self):
        for text in ('这些项目连续30天没有推进', '项目30天没动静', '应收逾期30天', '三个月以上的逾期欠款',
                     '单据逾期超过3个月', '三十到九十天的应收单据', '30到90天的应收单据列一下',
                     '逾期超过30个工作日', '项目已延期超过30.1天', '项目延期超过-30天', '应收逾期余额超过1万美元',
                     '应收逾期余额超过$100', '逾期金额超过2万港币', '逾期应收原值超过30万元',
                     '应收逾期金额大于0.00000000000000000000001元', '逾期天数小于大于30天',
                     '应收逾期余额超过1.2e5元', '应收逾期超过三十天且余额超过100万', '逾期金额超过一万二',
                     '费用超支超过0.005元', '收入目标达成率低于80', '订货达成率小于十万元',
                     '收入和回款完成率都低于85%', '收入完成率80%到95%之间', '差旅超预算超过20万元',
                     '收入超过目标10%', '收入比目标高出15%', '收入完成率比上月高出5%', '延期天数比上月多10天以上',
                     '费用执行率大于90%', '未完项目延期超过8天且已停滞15天', '项目延期超过20万元',
                     '未完项目进度不足90%', '应收逾期天数超过2万元', '应收逾期金额超过30天',
                     '同一客户逾期金额合计超过1000万的有几家', '逾期超过100万元的客户有哪几个',
                     '收入低于15万元的代表处', '毛利率低于10%', '回款达成率介于75%和85%',
                     '哪些代表处回款同比增长超过25%', '逾期余额=100元', '费用超支超过1万2千元',
                     '项目延期超过30天以上', '验收中项目延期超过15天', '逾期天数超过大约30天'):
            with self.subTest(text=text), self.assertRaises(ValueError):
                monitor.parse(text)


class MeasureTests(unittest.TestCase):
    def test_month_end_day_boundaries_no_paid_future_or_other_period_rows(self):
        rows = [ar('F1', 30), ar('F2', 31, paid=123), ar('F3', 0), ar('F4', -1), ar('F5', 150, paid=1000000),
                ar('F6', None), ar('F7', 45, office='西区'), ar('F1', 160, period='202401')]
        snapshot = {'receivables': rows}
        for op, expected in (('gt', ['F2']), ('gte', ['F2', 'F1']), ('lt', []), ('lte', ['F1'])):
            with self.subTest(op=op):
                result = report(snapshot, 'ar_days', op, '30', '东区')
                self.assertEqual(keys(result), expected)
                self.assertEqual((result['covered'], result['total']), (5, 6))
                self.assertIn('2024-02-29', result['summary'])
                self.assertIn('到期日', result['summary'])
        all_offices = report(snapshot, 'ar_days', 'gt', 30)
        self.assertEqual(keys(all_offices), ['F7', 'F2'])
        self.assertIn('19,998.77元', all_offices['headline'])
        self.assertEqual(all_offices['rows'][1]['values'][-1], '9,998.77元')

    def test_strict_cent_arithmetic_single_invoice_no_customer_netting(self):
        rows = [dict(ar('甲', 1, amount=1000001), customer='同一客户'), dict(ar('乙', 1), customer='同一客户'),
                ar('丙', 90, amount=1, paid=0), ar('丁', 50, amount=99, paid=100), ar('戊', 3, paid=None)]
        data = {'receivables': rows}
        self.assertEqual(keys(report(data, 'ar_balance', 'gt', 1)), ['甲'])
        self.assertEqual(keys(report(data, 'ar_balance', 'lt', 1)), ['丙'])
        result = report(data, 'ar_balance', 'gte', '0.000001')
        self.assertEqual(keys(result), ['甲', '乙', '丙'])
        self.assertEqual(result['covered'], 3)
        self.assertIn('20,000.02元', result['headline'])
        self.assertIn('0.01元', result['formula'])

    def test_unfinished_uses_stage_not_progress_missing_dates_and_paused_included(self):
        rows = [project('A', '暂停', delay=32, idle=0), project('B', '完成', delay=None, idle=None),
                project('C', '未知', delay=90), project('D', None, delay=45), project('E', delay=0, idle=35),
                dict(project('F', delay=15, idle=None), progress=100), project('G', delay=None, idle=32),
                project('H', delay=-1, idle=-1)]
        data = {'projects': rows}
        delay = report(data, 'project_delay', 'gte', 15)
        self.assertEqual((delay['covered'], delay['total']), (5, 8))
        self.assertEqual(keys(delay), ['A', 'F'])
        self.assertEqual(delay['rows'][1]['values'][-1], '15天')
        self.assertEqual(keys(report(data, 'project_delay', 'lt', 30)), ['F'])
        idle = report(data, 'project_idle', 'gt', 30)
        self.assertEqual(keys(idle), ['E', 'G'])
        self.assertEqual(idle['covered'], 4)
        self.assertIn('晚于月末', idle['summary'])
        self.assertEqual(keys(report(data, 'project_idle', 'lte', 0)), ['A'])

    def test_budget_does_not_net_savings_or_exclude_zero_budget(self):
        data = {'ledger': [ledger('甲', budget=0, expense=1), ledger('乙', budget=2000000, expense=1),
                           ledger('丙', budget=1, expense=1000001), ledger('丁', budget=0), ledger('戊', expense=500)]}
        result = report(data, 'expense_overrun', 'gt', 0)
        self.assertEqual(keys(result), ['丙', '甲'])
        self.assertIn('10,000.01元', result['headline'])
        self.assertEqual((result['covered'], result['total']), (3, 5))
        self.assertEqual(keys(report(data, 'expense_overrun', 'lt', 1)), ['甲'])

    def test_rates_compare_exact_values_forego_missing_or_zero_target_allow_credit_notes(self):
        data = {'ledger': [ledger('差一分', revenue=84999999, revenue_target=100000000),
                           ledger('刚好', revenue=85000000, revenue_target=100000000),
                           ledger('差额冲销', revenue=-5, revenue_target=100),
                           ledger('多一分', revenue=85000001, revenue_target=100000000),
                           ledger('零目标', revenue=0, revenue_target=0),
                           ledger('缺目标', revenue=100), ledger('缺实际', revenue_target=100)]}
        result = report(data, 'revenue_rate', 'lt', 85)
        self.assertEqual(keys(result), ['差额冲销', '差一分'])
        self.assertEqual(result['rows'][1]['values'][-1], '<85%')
        self.assertIn('目标为零', result['summary'])
        self.assertEqual((result['covered'], result['total']), (4, 7))
        high = report(data, 'revenue_rate', 'gte', 85)
        self.assertEqual(keys(high), ['多一分', '刚好'])
        self.assertEqual(high['rows'][0]['values'][-1], '>85%')
        self.assertEqual(keys(report(data, 'revenue_rate', 'gt', '84.999999')), ['多一分', '刚好'])
        both = {'ledger': [ledger('甲', orders=90, cash=82, order_target=100, cash_target=100)]}
        self.assertEqual(keys(report(both, 'cash_rate', 'lt', 85)), ['甲'])
        self.assertEqual(keys(report(both, 'orders_rate', 'lt', 85)), [])

    def test_no_records_unknown_and_empty_hit_set_are_distinct(self):
        empty = report({}, 'cash_rate', 'lt', 85)
        unknown = report({'ledger': [ledger('甲')]}, 'cash_rate', 'lt', 85)
        clear = report({'ledger': [ledger('甲', cash=100, cash_target=100)]}, 'cash_rate', 'lt', 85)
        self.assertEqual([(r['total'], r['covered']) for r in (empty, unknown, clear)], [(0, 0), (1, 0), (1, 1)])
        self.assertEqual(len({r['headline'] for r in (empty, unknown, clear)}), 3)
        self.assertFalse(any(r['rows'] for r in (empty, unknown, clear)))

    def test_reject_conflicting_duplicates_invalid_period_and_keep_snapshot_intact(self):
        row = ar('单据', 31)
        original = {'receivables': [row, dict(row, sheet='不同工作表')]}
        before = deepcopy(original)
        self.assertEqual(keys(report(original, 'ar_days', 'gt', '30')), ['单据'])
        self.assertEqual(original, before)
        with self.assertRaisesRegex(ValueError, '重复主键'):
            report({'receivables': [row, dict(row, paid=100)]}, 'ar_days', 'gt', '30')
        for period in ('202413', '20240201', 202402, None):
            with self.assertRaises(ValueError):
                monitor.evaluate(original, period, '', monitor.parse('应收逾期超过30天'))

    def test_default_engine_alignment_and_json_shape(self):
        snapshot = ops_store._demo_tables()
        for period in ('202610', '202611'):
            base = {q['id']: q['table']['rows'] for q in ops_engine.evaluate(snapshot, period)}
            for item in monitor.catalog():
                result = monitor.evaluate(snapshot, period, '', monitor.parse(item['example']))
                self.assertEqual((result['source'], result['unit']), (item['source'], item['unit']))
                for row in result['rows']:
                    self.assertEqual(row['key'], row['values'][0])
                    self.assertEqual(len(row['values']), len(result['columns']))
                    self.assertTrue(all(type(v) is str for v in row['values']))
                json.dumps(result, ensure_ascii=False, allow_nan=False)
            for rule, n, expected in (
                    ('ar_days', 90, {r[0] for r in base['ar_age'] if int(r[4]) > 90}),
                    ('project_delay', 0, {r[0] for r in base['project_delay']}),
                    ('project_idle', 30, {r[0] for r in base['project_stale']}),
                    ('expense_overrun', 0, {r[0] for r in base['budget_pressure'] if not r[3].startswith(('-', '0元'))})):
                actual = monitor.evaluate(snapshot, period, '', dict(rule=rule, op='gt', value=n))
                self.assertEqual(set(keys(actual)), expected, rule)


if __name__ == '__main__':
    unittest.main()

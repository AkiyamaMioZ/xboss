"""经营问句范围。显式日期或地区无法识别时不能退回本月、全体或上次选择。"""
import unittest

from app import ops_catalog, ops_scope


_MONTHS = [f'{year}{month:02d}' for year in range(2024, 2027) for month in range(1, 13)
           if (year, month) < (2026, 12)]
_META = {'periods': _MONTHS, 'latest': '202611'}
_NAMES = ['上海代表处', '北京代表处', '杭州代表处', '南京代表处', '广州代表处', '深圳代表处', '武汉代表处', '成都代表处']


def month(text, base='202608'):
    return ops_scope.period(text, _META, base)


def office(text, names=None, selected='南京代表处'):
    return ops_scope.office(text, _NAMES if names is None else names, selected)


class CalendarTests(unittest.TestCase):
    def test_well_formed_months_numbers_full_width_and_chinese(self):
        for text in ('2025年4月回款多少', '2025年四月回款多少', '25年4月回款多少', '二〇二五年四月回款多少',
                     '二零二五年的四月份', '二千零二十五年四月', '两千零二十五年四月', '二五年4月份收入', '2025.4预算', '2025/04回款', '2025-04收入',
                     '２０２５－０４ 收入', ' 2025 年 04 月 费用 ', '202504收入', '2025年04月末应收'):
            with self.subTest(text=text):
                self.assertEqual(month(text), '202504')
        for text in ('十一月', '去年十一月', '今年十一月份', '旧账看上年十一月', '前年十一月'):
            year = 2025 if '去年' in text or '上年' in text else 2024 if '前年' in text else 2026
            self.assertEqual(month(text), f'{year}11')

    def test_short_year_requires_unique_match_in_loaded_data(self):
        for months in (['192504', '202504'], ['202604']):
            with self.assertRaises(ValueError):
                ops_scope.period('25年四月', {'periods': months}, months[-1])

    def test_money_threshold_is_not_a_year_month_or_calendar_date(self):
        for text in ('欠款超过100000元', '逾期超过1000000.00元', '费用超过202611元的代表处',
                     '应收高于20261130元', '回款金额低于2026.10万元', '单笔超过100,000.00 元',
                     '金额超２，０２６，１１１．００元', '毛利小于￥1000000', '逾期超过人民币 202611',
                     '哪些代表处回款超过1000000.00', '逾期超100000天', '应收超过100000的有几笔'):
            with self.subTest(text=text):
                self.assertEqual(month(text), '202608')
        for text in ('202611 100000元以上应收', '2026年11月超过202504元的应收', '11月回款低于100000.00元'):
            with self.subTest(text=text):
                self.assertEqual(month(text), '202611')
        self.assertEqual(month('上月应收超过100000元'), '202607')
        with self.assertRaises(ValueError):
            month('20261130逾期超过100000元')

    def test_relative_months_respect_page_and_year_crossing(self):
        self.assertEqual(month('上月呢'), '202607')
        self.assertEqual(month('上个月的差旅费'), '202607')
        self.assertEqual(month('上期'), '202607')
        for text in ('上一个月', '前一期', '上个自然月', '上个会计期', '前一个月', '一个月之前'):
            self.assertEqual(month(text), '202607')
        self.assertEqual(month('上上个月的回款'), '202606')
        self.assertEqual(month('三个月前'), '202605')
        self.assertEqual(month('上个月', '202601'), '202512')
        self.assertEqual(month('上上期呢', '202601'), '202511')
        self.assertEqual(month('去年同期'), '202508')
        self.assertEqual(month('去年的同期呢'), '202508')
        self.assertEqual(month('去年的这个月呢'), '202508')
        self.assertEqual(month('上年同一个月'), '202508')
        self.assertEqual(month('上年同月'), '202508')
        self.assertEqual(month('前年同期'), '202408')
        self.assertEqual(month('上月收入同比变化'), '202607')
        self.assertEqual(month('上月与去年同期的收入相比'), '202607')

    def test_comparison_bases_do_not_replace_selected_month(self):
        for text in ('本月比上月收入增加多少', '与上月相比费用增加了吗', '去年同期以来，预算增量够覆盖费用增量吗',
                     '本期收入与去年同期相比', '环比上月收入', '去年同期收入同比', '当月差旅', '本月收入目标',
                     '上月收入达标，本月转为落后', '2026年8月和去年同期相比', '本月回款跟上月比呢',
                     '跟上个月比呢', '相较于上个月回款增加多少', '相对上期费用', '与去年同期比呢',
                     '跟去年同期相比', '本月收入比上月下降了多少', '本月和上个月的费用对比', '当期回款比上期高多少',
                     '去年同期比呢', '本月和去年同期的收入比起来，差多少'):
            with self.subTest(text=text):
                self.assertEqual(month(text), '202608')
        self.assertEqual(month('2026年11月收入和上个月相比下降了多少'), '202611')
        self.assertEqual(month('今年11月对比上月回款少了多少'), '202611')
        self.assertEqual(month('2026年11月对比去年同期回款多了多少'), '202611')
        self.assertEqual(month('上月回款比去年同期增长多少'), '202607')

    def test_multi_metric_comparison_uses_one_cutoff_and_one_baseline(self):
        for text in ('本月收入回款比上月分别增长多少', '本月订货、回款比上个月各自增加多少',
                     '本期订收回较上期分别变化多少', '本月费用和回款比去年同期分别增长多少',
                     '当月收入和回款与去年同期相比分别增加了多少'):
            with self.subTest(text=text):
                self.assertEqual(month(text), '202608')
        self.assertEqual(month('10月订货、回款比上月分别涨了多少'), '202610')
        self.assertEqual(month('上月收入回款比去年同期分别增长多少'), '202607')

    def test_mixed_time_requests_are_not_silently_merged(self):
        for text in ('上个月订货多少，这个月回款多少', '这个月预算多少，上期收入有多少', '上月和本月费用分别多少',
                     '上月订货、本月回款分别是多少', '本月收入比10月份多了多少', '本月回款比9月份多吗',
                     '相较于10月的回款，今年11月怎么样', '这个月和二〇二五年回款比', '北京本月回款跟十月比差了多少',
                     '本月与9月份相比订货额下降了多少', '和2026年10月相比，回款多多少', '10月预算、上月回款分别多少',
                     '十月份与本月比呢', '先看上个月的订货，再看本月的实际回款', '本月回款，去年同期收入',
                     '10月收入和9月回款', '十月份的收入和九月的回款分别是多少', '10月收入比9月回款多了多少',
                     '本月收入比上月回款多多少', '本月收入和上月回款分别增长多少', '上月订货和本月回款比较一下',
                     '本月收入、回款比上月分别是多少', '本月收入比去年同期回款增长多少'):
            with self.subTest(text=text), self.assertRaises(ValueError):
                month(text)

    def test_back_to_current_after_last_month_and_history_remains_comparable(self):
        last = month('上个月呢', base='202611')
        self.assertEqual(last, '202610')
        for text in ('这个月呢', '那这个月呢？', '本月呢', '这月呢', '这期呢', '那本期呢'):
            with self.subTest(text=text):
                self.assertEqual(month(text, last), '202611')
        for text in ('本月回款比上月增加多少', '当月呢', '只看单月', '本月收入目标'):
            self.assertEqual(month(text, last), last)
        meta = dict(periods=['202512', '202601'], latest='202601')
        previous = ops_scope.period('上月呢', meta, '202601')
        self.assertEqual(ops_scope.period('这个月呢', meta, previous), '202601')

    def test_latest_means_latest_available_not_host_calendar(self):
        for text in ('看本月', '改回最新', '最新收入', '回到本月', '切换到这个月', '最近一期回款', '最近一个月的预算'):
            self.assertEqual(month(text), '202611')
        self.assertEqual(month(''), '202608')
        self.assertEqual(month('预算', base=''), '202611')

    def test_allowed_rolling_windows_and_upcoming_schedules_keep_reference_month(self):
        for text in ('近三个月订收回', '年度累计KPI', '年内累计KPI', '年初至今预算进度', '连续三月回款',
                     '前三月费用均值', '最近六个月订收回走势', '未来30天多少应收到期',
                     '未来三十天到期的项目', '下月到期的应收', '验收环节有两周没推进的项目吗', '今天看什么',
                     '今天有哪些需要重点关注的代表处', '近三个月营收多少', '最近三个月差旅费用合计多少',
                     '过去三个月的毛利总额是多少', '近三个月可用预算一共多少', '过去三个月收款多少',
                     '换成最近三个月', '那近三个月呢', '只看近三个月', '近三个月毛利率', '最近3个月费用率',
                     '过去三个月差旅占比', '过去三个月出差费的比重', '近三月差旅占费用', '近三个月收入和毛利率'):
            with self.subTest(text=text):
                self.assertEqual(month(text), '202608')

    def test_no_implied_annual_quarterly_or_arbitrary_range_answer(self):
        for text in ('2025年收入', '2025预算', '今年回款多少', '去年回款多少', '上年费用', '今年前三季度费用',
                     '上季度回款多少', '2025Q1预算', '2025年上半年费用', '2025年11月至12月回款多少',
                     '2025年11月和2026年1月预算', '2026年8、9月预算', '2026年1-3月预算', '2026年一到三月',
                     '202610~202611回款多少', '2025年10月至本月', '上月和本月预算', '去年全年', '近五个月预算',
                     '年度回款', '2026年第三季度', '最近两期预算', '过去半年费用', '明年1月收入', '近六个月预算',
                     '前三个月预算多少', '过去六个月回款总额', '今年8/9月回款多少', '2026年4月和上月收入',
                     '一月份到现在的费用', '2026年四月以来', '10月至今预算', '上月到现在的收入',
                     '上月和去年同期回款多少', '2026年10月和去年同期的收入分别多少',
                     '过去三个月应收款多少', '前三个月回款合计多少'):
            with self.subTest(text=text), self.assertRaises(ValueError):
                month(text)

    def test_daily_weekly_invalid_and_unavailable_future_dates(self):
        for text in ('20250401回款多少', '202513预算', '2026年02月30日费用多少', '2026-10-01到2026-11-01预算',
                     '2025.9.30预算', '2025/11/14回款', '二〇二五年十月一号', '十三月', '0月', '2025年13月',
                     '2025年00月', '昨天回款多少', '过去一周预算', '去年正月销售', '近七天回款', '下月预计收入',
                     '未来90天到期的应收', '202612', '202311'):
            with self.subTest(text=text), self.assertRaises(ValueError):
                month(text)

    def test_missing_calendar_month_never_moves_to_nearest_present_row(self):
        meta = dict(periods=['202609', '202611'], latest='202611')
        with self.assertRaisesRegex(ValueError, '202610'):
            ops_scope.period('上月呢', meta, '202611')
        with self.assertRaises(ValueError):
            ops_scope.period('最新', {'periods': []}, '')


class OfficeTests(unittest.TestCase):
    def test_known_name_or_unambiguous_short_form(self):
        for text in ('北京', '北京的', '查看北京代表处', '北京代表处实际收入和回款差多少', '只看北 京',
                     '北京，差旅费用高吗', '切换到北京看回款', '北京市的收入', '北京地区的订收回', '北京与上月比较',
                     '换成北京，改看预算呢', '麻烦看看北京的营收和回款金额', '改到北京，看看出差费'):
            with self.subTest(text=text):
                self.assertEqual(office(text), '北京代表处')
        self.assertEqual(office('华东的毛利率', ['华东'], ''), '华东')
        self.assertEqual(office('west代表处本月收入', ['WEST代表处'], ''), 'WEST代表处')

    def test_all_is_explicit_and_plain_follow_up_retains_selection(self):
        for text in ('全部代表处', '按代表处看订收回', '各代表处投入产出', '哪些代表处', '所有区域', '全国', '哪几个代表处回款落后',
                     '哪家代表处收入最高', '不限代表处', '多少家代表处超支', '取消筛选', '回到整体',
                     '收入最高代表处', '回款最差的代表处', '代表处分别的预算', '代表处排名',
                     '哪里回款少', '哪儿的投入低', '哪些地方收入达标', '整个公司回款多少', '全体的费用是多少',
                     '公司总体营收', '上月新增了哪些超预算代表处'):
            with self.subTest(text=text):
                self.assertEqual(office(text), '')
        for text in ('上月呢', '今年4月预算', '近三个月订收回', '年内累计KPI', '这个代表处的预算',
                     '差旅费增加了吗', '为什么超预算', '今天要关注哪些业务', '回款下降的原因', '今年以来的投入产出',
                     '单据号 逾期多少', '发票号 回款进展', '这次预算还够不够', '上季度回款多少', '现在还有多少回款',
                     '我想了解预算', '长期逾期应收', '打开收入明细', '统计一下预算执行', '到目前为止回款多少',
                     '目前预算还剩多少', '延迟项目', '紧急项目', '拖欠回款', '资金投入', '关于预算',
                     '可用预算多少', '本月总体回款达成率是多少', '本月营收目标是多少', '营业收入目标完成情况',
                     '出差费占费用多少', '只看这个月', '切换到最新', '换成上个月', '对应单据呢', '只看营收',
                     '请给我报下营收', '帮我算算费用', '可支配预算', '先看订货，然后回款', '总计费用',
                     '改成60天呢', '换成10万元', '只看近三个月', '换成90%', '那些回款低于80%的代表处',
                     '只看单月', '换成单月呢', '这个月呢', '近三个月毛利率', '本月收入回款比上月分别增长多少'):
            with self.subTest(text=text):
                self.assertEqual(office(text), '南京代表处')

    def test_unknown_explicit_and_implicit_offices_never_use_old_selection(self):
        for text in ('天津代表处回款多少', '天津回款多少', '昆明的预算', '天津地区费用多少', '杭州西湖代表处回款多少',
                     '切换到昆明看回款', '查看华中区域预算', '切换到扬州', '查一下珠海的回款', '安庆预算', '东区预算',
                     '切换到未知办事处', '苏北分公司费用', '上海办事处回款多少', '北京分公司收入', '华中地区谁落后',
                     '我想知道上个月沈阳的回款是多少', '我想知道上个月衡阳回款多少', '回款多少，只看衡阳',
                     '营收多少，换成衡阳', '只看衡阳的营收', '总部费用多少', '总公司预算多少'):
            with self.subTest(text=text), self.assertRaises(ValueError):
                office(text)

    def test_known_prefix_must_not_win_over_full_or_longer_stem(self):
        names = ['华北代表处', '华北一区代表处', '长沙代表处', '长沙办事处']
        for text, target in [('华北一区代表处预算情况', '华北一区代表处'), ('华北一区回款', '华北一区代表处'),
                             ('华北代表处预算情况', '华北代表处'), ('长沙代表处回款多少', '长沙代表处'),
                             ('长沙办事处回款多少', '长沙办事处')]:
            self.assertEqual(office(text, names, ''), target)
        for text in ('华北二区代表处回款多少', '华北二区回款', '长沙回款多少', '长沙分公司回款'):
            with self.subTest(text=text), self.assertRaises(ValueError):
                office(text, names, '')

    def test_multiple_and_excluded_scopes_are_never_silently_reduced(self):
        for text in ('北京以外其他代表处回款', '除北京外的回款', '除了北京以外呢', '不看北京代表处',
                     '北京和天津', '北京和上海代表处回款多少', '北京、天津代表处对比预算', '北京和重庆比较',
                     '深圳与成都', '北京及安庆', '扬州与北京', '全部代表处和北京', '上海代表处以外',
                     '除珠海之外的所有代表处', '不包括上海的回款', '广州跟珠海对比', '广州跟珠海比较回款',
                     '把北京和其他代表处的回款对比一下'):
            with self.subTest(text=text), self.assertRaises(ValueError):
                office(text)

    def test_alternative_organization_dimensions_are_not_office_scopes(self):
        for text in ('按城市比较预算', '按省份比较收入', '分团队看费用', '哪些部门的回款最低'):
            with self.subTest(text=text), self.assertRaisesRegex(ValueError, '按代表处统计'):
                office(text)

    def test_every_catalog_question_is_a_supported_scope(self):
        for q in ops_catalog.catalog():
            for title in {q['title'], ops_catalog.SINGLE_OFFICE_TITLES.get(q['id'], q['title'])}:
                with self.subTest(title=title):
                    self.assertEqual(month(title), '202608')
                    self.assertEqual(office(title, selected=''), '')


if __name__ == '__main__':
    unittest.main()

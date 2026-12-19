"""独立手算经营样本与演示全量检查。只使用内存数据，完全不访问学习库。"""
from collections import Counter
from copy import deepcopy
from datetime import date, timedelta
import json
import unittest

from app import ops_engine as engine, ops_store


def ledger(period='202403', office='甲处', **fields):
    return dict(period=period, office=office, **fields)


def project(code, period='202403', office='甲处', **fields):
    return dict(dict(period=period, code=code, office=office, stage='交付', plan_date='2024-03-29',
                     customer='客户甲', progress=70, updated='2024-03-30', amount=10000), **fields)


def invoice(number, period='202403', office='甲处', **fields):
    return dict(dict(period=period, office=office, invoice=number, amount=10000, paid=0, due='2024-03-30',
                     customer='客户甲'), **fields)


def run_questions(period='202403', office='', **tables):
    data = {t: [dict(r, row=i) for i, r in enumerate(rows, 2)] for t, rows in tables.items()}
    return {q['id']: q for q in engine.evaluate(data, period, office)}


def metrics(q):
    return {m['label']: m['value'] for m in q['metrics']}


def points(q):
    return {m['label']: m['value'] for m in q['chart']['points']}


def records(q):
    return q['table']['rows']


class ContractTests(unittest.TestCase):
    def test_catalog_graph_has_real_distinct_questions(self):
        qs = engine.catalog()
        ids = {q['id'] for q in qs}
        self.assertEqual(len(qs), 60)
        self.assertEqual(len(ids), len(qs))
        self.assertEqual(len({q['title'] for q in qs}), len(qs))
        self.assertEqual(set(Counter(q['topic'] for q in qs).values()), {10})
        for q in qs:
            self.assertTrue(q['title'].endswith('？'))
            self.assertTrue(q['keywords'] and q['purpose'])
            self.assertTrue(set(q['related']) <= ids - {q['id']})
            self.assertGreaterEqual(len(q['related']), 2)
        qs[0]['related'].clear()
        self.assertTrue(engine.catalog()[0]['related'])

    def test_full_replay_scope_lineage_and_renderable_results(self):
        # 演示构造器是纯函数，不打开 SQLite。全部 35 期都测试汇总与每个代表处。
        snapshot = ops_store._demo_tables()
        before = deepcopy(snapshot)
        periods = sorted({r['period'] for r in snapshot['ledger']})
        offices = sorted({r['office'] for r in snapshot['ledger']})
        for p in periods:
            for office in ['', *offices]:
                qs = engine.evaluate(snapshot, p, office)
                if p == periods[-1] and not office:
                    self.assertTrue(all(q['available'] for q in qs))
                    stage = next(q for q in qs if q['id'] == 'project_stage')
                    self.assertEqual(metrics(stage)['固定码'], '66个')
                    self.assertEqual(sum(points(stage).values()), 66)
                    self.assertEqual(len(records(stage)), 66)
                for q in qs:
                    if not q['available']:
                        self.assertTrue(q['reason'])
                        self.assertFalse(q['evidence'] or q['metrics'] or q['score'])
                        continue
                    self.assertTrue(q['formula'] and q['action'] and q['summary'] and q['reason'])
                    self.assertTrue(q['metrics'] and q['chart']['points'])
                    self.assertTrue(0 < q['score'] <= 1)
                    self.assertIn(q['tone'], ('risk', 'gain', 'watch', 'neutral'))
                    self.assertIn(q['chart']['type'], ('line', 'bar', 'diverging'))
                    self.assertTrue(all(len(r) == len(q['table']['columns']) for r in records(q)))
                    self.assertEqual({r['source'] for r in q['evidence']}, set(q['tables']))
                    for ref in q['evidence']:
                        self.assertLessEqual(ref['period'], p)
                        if office:
                            self.assertEqual(ref['office'], office)
                        source = snapshot[ref['source']][ref['row'] - 2]
                        self.assertEqual((source['period'], source['office']), (ref['period'], ref['office']))
                json.dumps(qs, ensure_ascii=False, allow_nan=False)
        self.assertEqual(before, snapshot)

    def test_invalid_or_empty_scope_cannot_fall_back_to_other_data(self):
        with self.assertRaises(ValueError):
            engine.evaluate({}, '202413')
        for scope in (run_questions(), run_questions(office='不存在', ledger=[ledger(revenue=300)]),
                      run_questions(ledger=[ledger('202404', budget=0, expense=300)])):
            self.assertTrue(all(not q['available'] and q['reason'] for q in scope.values()))

    def test_missing_period_and_changed_office_set_cannot_impersonate_change(self):
        rows = [ledger('202401', revenue=1), ledger('202403', revenue=100),
                ledger('202404', revenue=600), ledger('202404', '乙处', revenue=400)]
        self.assertIn('202402', run_questions(ledger=rows)['flow_balance']['reason'])
        q = run_questions('202404', ledger=rows)['flow_drivers']
        self.assertFalse(q['available'])
        self.assertIn('乙处', q['reason'])
        q = run_questions('202404', '甲处', ledger=rows)['flow_drivers']
        self.assertEqual(metrics(q)['环比'], '500%')
        self.assertNotIn('其他地区', q['title'] + q['summary'])

    def test_zero_and_blank_do_not_merge_and_partial_inputs_keep_usable_measures(self):
        rows = [ledger('202402', revenue=0), ledger(revenue=211, revenue_target=300, budget=None, expense=219)]
        qs = run_questions(ledger=rows)
        self.assertIn('费用预算', qs['budget_base']['reason'])
        self.assertFalse(qs['budget_base']['available'])
        self.assertTrue(qs['flow_balance']['available'])
        self.assertEqual(records(qs['flow_balance']), [['收入', '0元', '2.11元', '2.11元', '—']])
        self.assertNotIn('订货', qs['flow_balance']['title'])
        self.assertIn('订货', qs['flow_balance']['summary'])
        self.assertEqual(metrics(qs['kpi_overview']), {'收入完成率': '70.33%'})
        self.assertFalse(qs['kpi_ytd']['available'])
        self.assertIn('202401', qs['kpi_ytd']['reason'])
        rows[1]['budget'] = 0
        qs = run_questions(ledger=rows)
        self.assertEqual(metrics(qs['budget_base'])['零预算支出'], '2.19元')
        self.assertEqual(metrics(qs['budget_pressure'])['预算执行率'], '—')

    def test_zero_matches_is_an_answer_not_missing_data(self):
        qs = run_questions(ledger=[ledger(expense=90, budget=100)])
        self.assertTrue(qs['budget_base']['available'])
        self.assertEqual(qs['budget_base']['tone'], 'neutral')
        self.assertEqual(records(qs['budget_base']), [])
        self.assertEqual(metrics(qs['budget_base'])['零预算支出'], '0元')
        self.assertFalse(qs['budget_travel']['available'])
        self.assertFalse(qs['budget_travel']['evidence'])


class LedgerTests(unittest.TestCase):
    def test_budget_and_kpi_separate_local_gaps_from_total(self):
        qs = run_questions(ledger=[
            ledger('202403', '甲处', budget=10000, expense=12001, revenue=13000, revenue_target=10000),
            ledger('202403', '乙处', budget=15000, expense=10000, revenue=7500, revenue_target=10000)])
        self.assertEqual(metrics(qs['budget_pressure'])['超支合计'], '20.01元')
        self.assertEqual(metrics(qs['budget_pressure'])['预算执行率'], '88%')
        self.assertIn('结余29.99元', qs['budget_pressure']['headline'])
        self.assertEqual(metrics(qs['budget_room'])['可用余量'], '50元')
        self.assertEqual(metrics(qs['budget_room'])['收入缺口'], '25元')
        self.assertEqual(metrics(qs['kpi_gap']), {'合计待补': '0元', '局部缺口': '25元', '超额完成': '30元'})

    def test_budget_decomposition_share_and_year_window(self):
        qs = run_questions(ledger=[
            ledger('202312', expense=100000, budget=0),
            ledger('202401', expense=11000, budget=10000),
            ledger('202402', expense=12000, budget=11000, travel=3000),
            ledger('202403', expense=15000, budget=10000, travel=6000)])
        self.assertEqual(points(qs['budget_acceleration']), {'差旅费': 30, '其他支出': 0})
        self.assertEqual(points(qs['budget_travel']), {'甲处': 15})
        self.assertEqual(metrics(qs['budget_cut'])['少降金额'], '40元')
        self.assertEqual(metrics(qs['budget_streak'])['累计差额'], '70元')
        self.assertEqual(metrics(qs['budget_ytd'])['累计支出'], '380元')
        self.assertEqual(len(qs['budget_ytd']['evidence']), 3)

    def test_spike_threshold_is_strict_and_no_lookahead(self):
        rows = [ledger(p, expense=10000) for p in ('202312', '202401', '202402')]
        rows += [ledger(expense=13000), ledger('202404', expense=999999)]
        q = run_questions(ledger=rows)['budget_spike']
        self.assertFalse(records(q))
        rows[-2]['expense'] += 1
        q = run_questions(ledger=rows)['budget_spike']
        self.assertEqual(records(q)[0][-1], '30.01%')

    def test_tied_first_place_removed_in_both_months(self):
        rows = []
        for k, a, b in [('甲处', 10, 100), ('乙处', 10, 100), ('丙处', 50, 25)]:
            rows.extend([ledger('202402', k, orders=a), ledger('202403', k, orders=b)])
        qs = run_questions(ledger=rows)
        self.assertEqual(metrics(qs['flow_concentration'])['剔除后环比'], '-50%')
        self.assertFalse(run_questions(office='甲处', ledger=rows)['flow_concentration']['available'])
        rows[-1]['orders'] = 100
        self.assertIn('并列', run_questions(ledger=rows)['flow_concentration']['reason'])

    def test_negative_bases_never_get_a_growth_percentage(self):
        rows = [ledger('202303', revenue=10000), ledger('202402', revenue=-3000), ledger(revenue=7500)]
        qs = run_questions(ledger=rows)
        self.assertEqual(metrics(qs['flow_yoy']), {'本月收入': '75元', '同比': '-25%', '环比': '—'})
        self.assertIn('反向', qs['flow_yoy']['headline'])
        self.assertEqual(records(qs['flow_balance'])[0][3], '105元')

    def test_aggregated_kpi_includes_actuals_at_zero_target_but_office_rating_does_not(self):
        rows = [ledger(revenue=900, revenue_target=1000),
                ledger(office='乙处', revenue=200, revenue_target=0)]
        qs = run_questions(ledger=rows)
        self.assertEqual(metrics(qs['kpi_overview'])['收入完成率'], '110%')
        self.assertEqual(metrics(qs['kpi_gap'])['合计待补'], '0元')
        self.assertEqual(len(records(qs['kpi_gap'])), 1)
        self.assertFalse(run_questions(office='乙处', ledger=rows)['kpi_gap']['available'])
        rows[0].update(revenue=999999, revenue_target=1000000)
        q = run_questions(office='甲处', ledger=rows)['kpi_overview']
        self.assertEqual(metrics(q)['收入完成率'], '<100%')
        self.assertEqual(q['tone'], 'risk')

    def test_ytd_not_mean_of_monthly_percentages_and_single_goal_fallback(self):
        rows = [ledger('202401', orders=9000, order_target=10000),
                ledger('202402', orders=10, order_target=100),
                ledger('202403', orders=120, order_target=100)]
        qs = run_questions(ledger=rows)
        self.assertEqual(metrics(qs['kpi_ytd'])['订货完成率'], '89.51%')
        self.assertIn('订货', qs['kpi_ytd']['title'])
        self.assertEqual(metrics(qs['kpi_rebound'])['滚动待补'], '10.7元')

    def test_roi_uses_totals_and_never_divides_by_zero(self):
        rows = [ledger(expense=100, revenue=500, gross_profit=25),
                ledger(office='乙处', expense=300, revenue=300, gross_profit=-25),
                ledger(office='丙处', expense=0, revenue=90000, gross_profit=0)]
        qs = run_questions(ledger=rows)
        self.assertEqual(metrics(qs['roi_revenue'])['每元费用对应收入'], '2元')
        self.assertEqual(metrics(qs['roi_revenue'])['可比范围'], '2/3家')
        self.assertEqual(metrics(qs['roi_margin'])['局部未覆盖'], '4元')
        self.assertFalse(qs['roi_weights']['available'])
        single = run_questions(office='甲处', ledger=rows)
        self.assertFalse(single['roi_peers']['available'])
        self.assertNotIn('最高', single['roi_debt']['title'])
        self.assertFalse(run_questions(office='丙处', ledger=rows)['roi_revenue']['available'])

    def test_margin_scenario_rounds_only_final_office_impact_to_fen(self):
        rows = [ledger('202402', revenue=2, gross_profit=1), ledger(revenue=3, gross_profit=0)]
        self.assertEqual(metrics(run_questions(ledger=rows)['roi_profit'])['测算影响'], '0.02元')
        rows[0].update(revenue=1, gross_profit=10**16)
        rows[1]['revenue'] = 10**16
        json.dumps(run_questions(ledger=rows), allow_nan=False)

    def test_rolling_orders_efficiency_compares_same_three_months_one_year_apart(self):
        rows = [ledger(m, expense=100, orders=200) for m in ('202301', '202302', '202303')]
        rows += [ledger(m, expense=200, orders=600) for m in ('202401', '202402', '202403')]
        qs = run_questions(ledger=rows)
        self.assertEqual(points(qs['roi_orders']), {'甲处': 1})
        self.assertFalse(qs['flow_trend']['available'])
        self.assertIn('202301', run_questions(ledger=rows[1:])['roi_orders']['reason'])

    def test_three_flow_signals_and_cash_history_separate_stock_from_flows(self):
        rows = [
            ledger('202401', orders=410, revenue=500, cash=450, cash_target=500),
            ledger('202402', orders=420, revenue=490, cash=440, cash_target=500),
            ledger('202403', orders=430, revenue=480, cash=410, cash_target=500),
            ledger('202401', '乙处', orders=520, revenue=500, cash=450, cash_target=400),
            ledger('202402', '乙处', orders=550, revenue=500, cash=540, cash_target=400),
            ledger('202403', '乙处', orders=500, revenue=515, cash=490, cash_target=400)]
        qs = run_questions(ledger=rows)
        self.assertEqual(points(qs['flow_diverge']), {'甲处': 0.1})
        self.assertEqual(points(qs['flow_slippage']), {'乙处': 0.5})
        self.assertEqual(points(qs['flow_orders']), {'甲处': 0.5, '乙处': 0.15})
        self.assertEqual(points(qs['flow_cash']), {'甲处': 0.7, '乙处': 0.25})
        self.assertEqual(points(qs['flow_run']), {'甲处': 1.7})
        self.assertEqual(points(qs['kpi_streak']), {'甲处': 2})
        self.assertFalse(qs['ar_overdue']['available'])

    def test_kpi_status_turn_and_increased_orders_with_lower_completion(self):
        rows = [ledger('202402', orders=10000, order_target=8000, revenue=7000, revenue_target=7000),
                ledger(orders=11000, order_target=11000, revenue=8000, revenue_target=8500,
                       cash=9400, cash_target=10000)]
        qs = run_questions(ledger=rows)
        self.assertEqual(points(qs['kpi_turn']), {'甲处': 5})
        self.assertEqual(points(qs['kpi_orders']), {'甲处': 6})
        self.assertEqual(points(qs['kpi_effect']), {'甲处': 25})
        self.assertEqual(records(qs['kpi_all'])[0][1], '1')

    def test_lagged_travel_and_cash_efficiency_use_the_right_months(self):
        rows = [ledger('202401', travel=100),
                ledger('202402', travel=200, orders=5000, expense=300, cash=900, revenue=2000),
                ledger('202403', orders=4900, expense=400, cash=1000, revenue=1800)]
        qs = run_questions(ledger=rows)
        self.assertEqual(points(qs['roi_trip']), {'甲处': -1})
        self.assertEqual(points(qs['roi_cash']), {'甲处': .5})
        self.assertEqual(qs['roi_cash']['headline'], '甲处每元费用对应的回款少了0.5元')
        self.assertEqual(points(qs['roi_change']), {'甲处': 2})
        self.assertFalse(qs['budget_travel']['available'])

    def test_two_efficiency_comparisons_and_total_vs_local_income_contributors(self):
        rows = [ledger('202402', revenue=2000), ledger('202402', '乙处', revenue=1000),
                ledger(revenue=1000, cash=500, expense=500, gross_profit=100),
                ledger(office='乙处', revenue=3000, cash=3000, expense=500, gross_profit=900)]
        qs = run_questions(ledger=rows)
        self.assertEqual(points(qs['roi_weights']), {'甲处': 40, '乙处': -40})
        self.assertEqual(points(qs['roi_peers']), {'甲处': 5})
        self.assertEqual(metrics(qs['flow_drivers']), {'增长合计': '20元', '下滑合计': '10元', '净变化': '10元'})

    def test_budget_yoy_and_rolling_flow_do_not_confuse_calendar_with_selected_rows(self):
        rows = [ledger('202303', budget=900, expense=750), ledger('202309', orders=888)]
        for month in ('202310', '202311', '202312', '202401', '202402', '202403'):
            rows.append(ledger(month, budget=1000, expense=900, orders=100, revenue=150, cash=50))
        rows[-1].update(orders=200, revenue=50)
        qs = run_questions(ledger=rows)
        self.assertEqual(points(qs['budget_yoy']), {'甲处': -0.5})
        self.assertEqual(points(qs['flow_trend']), {'订货': 1, '收入': -1, '回款': 0})
        self.assertEqual(records(qs['flow_trend'])[0][0], '202310')
        cash_only = run_questions(ledger=[ledger(r['period'], cash=r['cash']) for r in rows[-6:]])['flow_trend']
        self.assertEqual(metrics(cash_only), {'回款': '1.5元'})
        self.assertIn('回款1.5元', cash_only['summary'])
        self.assertIn('缺少收入', cash_only['summary'])
        self.assertNotIn('收入', cash_only['title'])


class SnapshotTests(unittest.TestCase):
    def test_customer_concentration_and_leader_receivables_use_identified_customers_only(self):
        invoices = [invoice('A'), invoice('B'), invoice('C', customer='乙客户', amount=8000),
                    invoice('D', customer='丙客户', amount=7000),
                    invoice('E', customer='丁客户', amount=5000, office='乙处'),
                    invoice('F', customer=None, amount=10000)]
        ledger_rows = [ledger(revenue=2000, expense=400), ledger(office='乙处', revenue=3000, expense=300)]
        qs = run_questions(receivables=invoices, ledger=ledger_rows)
        self.assertEqual(metrics(qs['ar_customers'])['前三名合计'], '350元')
        self.assertEqual(metrics(qs['ar_customers'])['全部逾期'], '500元')
        self.assertIn('70%', qs['ar_customers']['headline'])
        self.assertEqual(metrics(qs['roi_debt'])['逾期余额'], '50元')
        self.assertEqual(records(qs['roi_debt'])[0][0], '乙处')

    def test_aging_and_forward_buckets_use_calendar_day_boundaries(self):
        end = date(2024, 3, 31)
        ages = (0, 1, 30, 31, 60, 61, 90, 91, -1, -7, -8, -28, -29, -30, -31)
        rs = [invoice(str(n), amount=101, paid=1, due=(end - timedelta(days=n)).isoformat()) for n in ages]
        rs.append(invoice('已收清', paid=10000, due='2023-01-01'))
        qs = run_questions(receivables=rs)
        self.assertEqual(metrics(qs['ar_overdue'])['逾期余额'], '7元')
        self.assertEqual(metrics(qs['ar_overdue'])['未收余额'], '15元')
        self.assertEqual(list(points(qs['ar_age']).values()), [2, 2, 2, 1])
        self.assertEqual(list(points(qs['ar_due']).values()), [2, 1, 0, 1, 2])
        self.assertFalse(records(qs['ar_unpaid']))

    def test_new_overdue_collection_and_extension_are_paired_not_inferred(self):
        rs = [invoice('A', '202402', due='2024-02-10', paid=2000), invoice('A', due='2024-02-10', paid=5000),
              invoice('B', '202402', due='2024-02-29'), invoice('B', due='2024-02-29'),
              invoice('C', '202402', due='2024-02-01'), invoice('D', due='2024-03-01'),
              invoice('E', '202402', due='2024-03-01'), invoice('E', due='2024-04-01')]
        qs = run_questions(receivables=rs)
        self.assertEqual(metrics(qs['ar_recovery']), {'可比逾期余额': '80元', '本月净收回': '30元',
                                                      '净回收率': '37.5%', '排除单据': '1笔'})
        self.assertEqual([r[0] for r in records(qs['ar_new'])], ['B'])
        self.assertEqual(records(qs['ar_drift'])[0][4], '31')
        self.assertEqual(metrics(qs['ar_unpaid'])['零回款逾期单'], '2笔')
        rs[1]['paid'] = 1900
        self.assertEqual(metrics(run_questions(receivables=rs)['ar_recovery'])['本月净收回'], '-1元')
        rs[1]['amount'] += 123
        self.assertFalse(run_questions(receivables=rs)['ar_recovery']['available'])

    def test_cash_scenario_no_cross_office_netting_or_missing_office_zero(self):
        rows = [ledger(cash_target=5000, cash=1000),
                ledger(office='乙处', cash_target=10000, cash=10001),
                ledger(office='丙处', cash_target=80000, cash=0)]
        invoices = [invoice('A', paid=9000), invoice('B', office='乙处', paid=0)]
        qs = run_questions(ledger=rows, receivables=invoices)
        self.assertEqual(metrics(qs['kpi_cash']), {'当前局部缺口': '40元', '最多可补': '10元', '测算仍缺': '30元'})
        self.assertEqual(metrics(qs['ar_cash'])['逾期余额'], '100元')
        self.assertFalse(run_questions(office='丙处', ledger=rows, receivables=invoices)['kpi_cash']['available'])

    def test_cross_table_matches_month_office_and_code_and_counts_project_once(self):
        ps = [project('A'), project('B', stage='完成', progress=100), project('C', office='乙处')]
        rs = [invoice('一', project='A'), invoice('二', project='A', paid=1), invoice('三', project='B'),
              invoice('四', project='C'), invoice('五', period='202402', project='A')]
        q = run_questions(projects=ps, receivables=rs)['ar_projects']
        self.assertEqual(metrics(q), {'涉及项目': '1个', '逾期余额': '199.99元', '可比单据': '3/4笔'})
        self.assertEqual(records(q)[0][4], '2')
        self.assertEqual(len(q['evidence']), 7)
        self.assertFalse(run_questions(projects=ps, receivables=[rs[3]])['ar_projects']['available'])

    def test_duplicate_and_missing_project_snapshots(self):
        a = project('A', amount=None)
        rows = [project('A', '202402'), a, a.copy(), project('B', stage=None),
                project('C', stage='完成', progress=100), project('D', '202404')]
        qs = run_questions(projects=rows)
        self.assertEqual(metrics(qs['project_stage'])['固定码'], '3个')
        self.assertEqual(metrics(qs['project_stage'])['完成占比'], '50%')
        self.assertEqual(points(qs['project_stage'])['阶段不明'], 1)
        self.assertEqual(metrics(qs['project_delay'])['已填项目额'], '未填')
        self.assertEqual(points(qs['project_delay']), {'A': 2})
        self.assertIn('字段不全', qs['project_delay']['summary'])
        rows.append(project('A', stage='暂停'))
        q = run_questions(projects=rows)['project_stage']
        self.assertFalse(q['available'])
        self.assertIn('冲突', q['reason'])

    def test_stage_progress_delay_and_staleness_use_different_thresholds(self):
        rows = [project('A', stage='验收', progress=90, updated='2024-03-17', plan_date='2024-03-31'),
                project('B', stage='暂停', progress=79.5, updated='2024-02-29', plan_date='2024-04-30'),
                project('C', progress=80, updated='2024-03-01', plan_date='2024-04-01'),
                project('D', plan_date='2024-05-01'), project('E', stage='完成', progress=100, updated='2024-01-01')]
        qs = run_questions(projects=rows)
        self.assertFalse(records(qs['project_delay']))
        self.assertEqual(points(qs['project_accept']), {'A': 14})
        self.assertEqual(points(qs['project_due']), {'B': 20.5})
        self.assertEqual(points(qs['project_stale']), {'B': 31})
        rows[1]['progress'] = 79.999
        self.assertEqual(records(run_questions(projects=rows)['project_due'])[0][4], '<80%')
        rows[0]['plan_date'] = None
        qs = run_questions(projects=rows[:1])
        self.assertFalse(qs['project_delay']['available'])
        self.assertIn('计划完成日', qs['project_delay']['reason'])

    def test_stage_history_disallows_moved_office_and_infers_no_change_for_unmatched_codes(self):
        rows = []
        for code, a, b in [('A', '交付', '验收'), ('B', '暂停', '签约'), ('C', '验收', '暂停'),
                           ('D', '验收', '交付'), ('E', '交付', '交付')]:
            rows += [project(code, '202402', stage=a, progress=75.6),
                     project(code, stage=b, progress=70.1, plan_date='2024-04-04')]
        rows += [project('X', '202402'), project('X', office='乙处', stage='暂停'), project('新增')]
        qs = run_questions(projects=rows)
        self.assertEqual(list(points(qs['project_shift']).values()), [1, 1, 1, 1, 1])
        self.assertEqual(metrics(qs['project_slip'])['计划后移'], '5个')
        self.assertEqual(points(qs['project_slip'])['A'], 6)
        self.assertEqual(records(qs['project_progress'])[0][-1], '-5.5个百分点')
        self.assertEqual(metrics(qs['project_progress'])['可比较'], '1个')

    def test_explicit_no_risk_differs_from_blank_and_qualified_statements(self):
        clean = ['无风险。', '暂无风险。', '未发现风险', '暂无明显风险', '目前未见异常', '尚未发现风险点！',
                 '0', '无', ' no risk ', '正常', '否', '目前没有任何风险']
        blank = [None, '', '  ', '—']
        flagged = ['无风险，但验收材料未齐', '无新增风险，旧问题仍待解决', '无重大风险', '暂无回款']
        rows = [project(str(i), risk=text) for i, text in enumerate(clean + blank + flagged)]
        q = run_questions(projects=rows)['project_risk']
        self.assertEqual(metrics(q)['有风险记录'], f'{len(flagged)}个')
        self.assertEqual(metrics(q)['风险栏空白'], f'{len(blank)}个')
        self.assertCountEqual([row[-1] for row in records(q)], flagged)
        q = run_questions(projects=rows[:len(clean)])['project_risk']
        self.assertIn('均已填写', q['summary'])
        self.assertNotIn('空白', q['action'])
        self.assertEqual(q['tone'], 'neutral')
        completed = run_questions(projects=[project('A', stage='完成')])['project_risk']
        self.assertIn('没有未完项目', completed['headline'])
        self.assertNotIn('均已填写', completed['summary'])

    def test_customer_and_risk_records_are_not_duplicates_of_project_totals(self):
        rows = [project('A', risk='暂无风险'), project('B', risk='需要补验收材料'),
                project('C', stage='完成', risk='历史风险', progress=100),
                project('D', customer=None), project('E', customer='客户乙')]
        qs = run_questions(projects=rows)
        self.assertEqual(points(qs['project_customer']), {'客户甲': 2})
        self.assertEqual(metrics(qs['project_risk'])['有风险记录'], '1个')
        self.assertEqual(records(qs['project_risk'])[0][-1], '需要补验收材料')


if __name__ == '__main__':
    unittest.main()

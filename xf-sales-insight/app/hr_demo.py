"""Fictional November headcount. Demonstration sales use the same six business units."""
from collections import defaultdict
from datetime import date, timedelta
from functools import lru_cache
import random

from . import analytics, hr_io

AS_OF = '2026-11-30'
_OWNERS = ['杜娜', '白娜', '刘杰知', '侯天雨', '廖明', '王华书', '王辉涵', '韩怡', '严平', '陆书伟', '向欣', '陆怡立']
_LINES = (
    # group, department, sales business unit, staffing variance, simulated attainment, headcount
    ('渠道与生态BG', '生态合作部', '渠道业务部', 0, .89, 68),
    ('政企BG', '金融业务部', '金融业务部', -7, 1.14, 80),
    ('政企BG', '制造业务部', '制造业务部', 2, .97, 69),
    ('政企BG', '能源业务部', '能源业务部', 1, 1.08, 58),
    ('运营商BG', '运营商业务部', '网络业务部', 4, .81, 96),
    ('互联网BG', '云服务业务部', '云服务业务部', 0, 1.05, 72),
)
# The coefficients below only generate aggregate headcount costs. No individual
# compensation or identifying documents are generated or stored.
_ROLES = {
    '伙伴经理': ('渠道拓展', '销售', '渠道签单额', 1.0),
    '客户经理': ('客户经营', '销售', '签单额', 1.0),
    '解决方案经理': ('方案设计', '售前', '中标额', .84),
    '产品经理': ('产品规划', '产品', '产品签单额', .65),
    '交付经理': ('履行合同', '交付', '验收额', .75),
    '回款专员': ('应收跟进', '财务', '回款额', .62),
    '业务运营专员': ('业务运营', '运营', None, None),
    '业务主管': ('团队管理', '管理', '团队达成率', None),
}
_COURSES = (('需求访谈', '客户'), ('合同与验收', '交付'), ('产品方案评审', '专业'), ('客户经营实训', '实训'))
_TASKS = ('梳理重点项目的验收时间', '核对客户回款计划', '复盘本月商机推进情况', '提交下季度资源需求')


def _name(rnd, i):
    if i <= len(_OWNERS):
        return _OWNERS[i - 1]
    return (rnd.choice('顾叶张沈李温陈徐凌杨池魏唐詹陶赵王齐姜邱韩周吕林郑余黄陆曹蔡林谢岳何冯')
            + rnd.choice('可宁南伊雅越如知乐斯平若恬紫沐旻语书行致和思念')
            + rnd.choice('文嘉瑶安云尧帆乐轩远君格岚程舒真希凡铭言泽清柏悦'))


_ANNUAL_COST = {'伙伴经理': 32, '客户经理': 38, '解决方案经理': 46, '产品经理': 42, '交付经理': 27,
                '回款专员': 22, '业务运营专员': 24, '业务主管': 52}


@lru_cache(maxsize=1)
def example():
    rnd = random.Random(20261130)
    today = date.fromisoformat(AS_OF)
    period = AS_OF[:7].replace('-', '')
    months = [f'{period[:4]}{i:02}' for i in range(1, int(period[-2:]) + 1)]
    progress = len(months) / 12
    money = defaultdict(int)
    for r in analytics._demo():
        if r[0] in months:
            money[r[4], r[0]] += r[-1]
    data = dict(people=[], lines={}, jobs={}, monthly={}, training={}, career={}, actions={})
    for bg, dept, line, variance, attainment, count in _LINES:
        owners = line == '渠道业务部'
        first_id = len(data['people']) + 1
        n_sellers = 12 if owners else count // 4
        actual = sum(money[line, m] for m in months) / 1e6
        plan = round(actual / attainment / progress)
        positions = (['伙伴经理' if owners else '客户经理'] * n_sellers
                     + ['业务主管'] * 5
                     + [r for r in ('解决方案经理', '产品经理', '交付经理', '回款专员', '业务运营专员')
                        for _ in range((count - 5 - n_sellers) // 5)])
        positions += ['解决方案经理'] * (count - len(positions))
        people = []
        for j, pos in enumerate(positions):
            n = first_id + j
            eid = f'H{n:04}'
            div, family, metric, factor = _ROLES[pos]
            cadre = pos == '业务主管'
            head = j == n_sellers + 2
            lead = n_sellers + (2 if cadre else j % 2 if j < n_sellers else 3 + j % 2)
            manager = None if head else f'H{first_id+lead:04}'
            contract = not cadre and j > n_sellers and pos in ('交付经理', '业务运营专员') and rnd.random() < .40
            age = rnd.randint(35, 49) if cadre else rnd.randint(23, 49)
            years = age - 22
            hire = today - timedelta(days=rnd.randint(5 if not cadre else 800, min(years, 13) * 365))
            tenure = round((today - hire).days / 365.2425, 2)
            grade = (21 if head else 19) if cadre else rnd.randint(13, 18)
            recruit = '社招' if years - tenure > 2 else '校招'
            evals = [rnd.choice(['A', 'B+', 'B+', 'B', 'B', 'B', 'C', 'C', 'D'])
                     if tenure >= stop else None for stop in (1.25, .75, .25)]
            expectation = round(plan * factor / positions.count(pos)) if factor else None
            target = round(expectation * rnd.uniform(.88, 1.12)) if expectation else None
            strain = line == '网络业务部' and pos == '产品经理'
            attrs = dict(age=age, work_years=years, tenure=tenure, grade=grade,
                         edu=rnd.choice(['博士', '硕士', '本科', '本科', '大专及以下']),
                         recruit_type=recruit, recruit_scene=rnd.choice(
                             ['行业招聘', '员工推荐', '招聘平台'] if recruit == '社招' else ['春招', '秋招']),
                         perf_old=evals[0], perf_prev=evals[1], perf=evals[2],
                         potential=rnd.randint(24, 96) if tenure >= .25 else None,
                         mlt_eval=rnd.choice(['前30%', '后20%', None, None]),
                         eval_3y=rnd.choice(['前30%', '后20%', None]) if tenure >= 3 else None,
                         values_score=round(rnd.uniform(2.7, 5), 1),
                         engagement=rnd.randint(45, 60) if strain else rnd.randint(65, 99),
                         collab_360=round(rnd.uniform(2.8, 5), 1))
            row = {k: None for k in hr_io.PEOPLE}
            if not contract:
                row.update(attrs)
            row.update(emp_id=eid, name=_name(rnd, n), position=pos, dept=dept, division=div,
                       min_dept=dept + ('管理组' if head else '一组' if (j - n_sellers if cadre else j) % 2 == 0 else '二组'),
                       bg=bg, bp_line=line, job_family=family, hire=hire.isoformat(), metric=metric,
                       role='合作' if contract else '干部' if cadre else '员工', emp_type='合作' if contract else '正式',
                       cadre_title='部门负责人' if head else '团队主管' if cadre else None, mgr_id=manager,
                       origin=dict(sheet='在岗人员', row=n+1), target=target)
            monthly = []
            for m in months:
                if m < hire.strftime('%Y%m'):
                    continue
                monthly.append(dict(month=m, visits=rnd.randint(1, 15), opportunities=rnd.randint(0, 5),
                                    expense=round(rnd.uniform(.04, .93), 3), attendance=rnd.randint(90, 100)/100,
                                    leave=rnd.randint(0, 3), trip=rnd.randint(0, 12),
                                    overtime=rnd.randint(48, 65) if strain else rnd.randint(3, 36),
                                    output=round(target / 12 * (.67 if strain else attainment) * rnd.uniform(.64, 1.32), 2)
                                    if target else None))
            if target is not None:
                row['output_ytd'] = round(sum(m['output'] for m in monthly), 2)
            data['monthly'][eid] = monthly
            job_key = pos + '@' + line
            data['jobs'][job_key] = dict(expected_per_head=expectation,
                                         labor=round(positions.count(pos)*progress*_ANNUAL_COST[pos], 2))
            data['career'][eid] = [dict(date=hire.isoformat(), event='入职', detail=f'{dept} · {pos}')]
            if tenure > 2 and not contract:
                data['career'][eid].append(dict(date=(today - timedelta(days=465)).isoformat(),
                                                event='轮岗', detail=f'{div}项目组'))
            data['training'][eid] = [dict(date=(today - timedelta(days=i*60+3)).isoformat(), course=name,
                                          category=category, hours=rnd.randint(2, 12), passed=rnd.choice([True, True, False]))
                                     for i, (name, category) in enumerate(rnd.sample(_COURSES, rnd.randint(1, 4)))
                                     if (today - hire).days >= i*60 + 3]
            tasks = []
            for task in rnd.sample(_TASKS, 2):
                due = today + timedelta(days=rnd.randint(-22, 29))
                if due < hire:
                    continue
                status = ('已完成' if rnd.random() < .62 else '延期' if due < today else '进行中')
                tasks.append(dict(action=task, status=status, due=due.isoformat()))
            data['actions'][eid] = tasks
            people.append(row)
        # The example roster provides explicit backup assignments. No prediction
        # is made from age, tenure, performance or assessment categories.
        lead = people[n_sellers]
        lead.update(deputy_id=people[0]['emp_id'], reserve_id=people[2]['emp_id'])
        data['people'].extend(people)
        data['lines'][line] = dict(target_rev=plan, actual_rev=actual,
                                  cost_budget=count * 39, hc_plan=sum(p['emp_type'] == '正式' for p in people) - variance,
                                  by_month={m: money[line, m] / 1e6 for m in months})
    return data

"""合同号唯一归属，按会计月核对销售明细。收入在本模块不与经营汇总表相加。"""
from collections import Counter, defaultdict
from math import log1p
from statistics import median
from urllib.parse import urlencode

from . import analytics
from .partner_io import RESOURCES, TIERS


def _rate(amount, other):
    return (amount - other) / abs(other) if other and amount is not None else None


def _yuan(cents):
    return cents / 100 if cents is not None else None


def _sum(series, periods):
    return sum(series.get(m, 0) for m in periods)


def _month_range(end, n):
    return [analytics._shift(end, i) for i in range(1 - n, 1)]


def _base(p):
    return {k: p.get(k) for k in ('pid', 'name', 'pool', 'tier', 'owner')}


def _amount(series, periods):
    return _yuan(_sum(series, periods)) if periods else None


def _customer_totals(contracts, names):
    values = defaultdict(int)
    for c in contracts:
        values[c['customer_code']] += c['fen']
    return [dict(code=code, name=names[code], amount=_yuan(v)) for code, v in
            sorted(values.items(), key=lambda x: (-x[1], x[0]))]


class Business:
    def __init__(self, model, sales):
        end = model.as_of[:7].replace('-', '')
        groups = ('政企 BG', '渠道与生态 BG') if model.demo else ()
        params = dict(period_to=end)
        if groups:
            params['bu_lv1'] = list(groups)
        mapping = {r['contract']: r['pid'] for r in model.data['deals']}
        months = _month_range(end, 12)
        periods = _month_range(end, int(end[-2:]))
        previous = [analytics._shift(m, -12) for m in periods]
        available = set(sales.periods) if sales else set()
        actual = [m for m in periods if m in available]
        # An incomplete year may be inspected but does not imply zero in missing months.
        comparable = bool(actual) and len(actual) == len(periods) and all(m in available for m in previous)
        previous = previous if comparable else []
        self.months = months
        self.period = (f'{end[:4]} 年 1–{int(end[-2:])} 月' if len(actual) == len(periods)
                       else f'{end[:4]} 年已提供 {len(actual)} 个月')
        self.end = end
        self.current = actual
        self.contracts = defaultdict(list)
        self.by_pid, self.resources = {}, {}
        self.events = []
        self.tiers = []
        self.groups = groups
        self.monthly = defaultdict(Counter)
        supply, business, baseline = Counter(), Counter(), Counter()
        matched = set()
        direct_n = partner_n = 0
        names = {}
        if sales and mapping:
            records = sales.query('period,contract_no,customer_name,customer_code,project_name,product_seg,fen',
                                  params, 'ORDER BY period DESC, contract_no')
            for c in records:
                m, amount, no = c['period'], c['fen'], c['contract_no']
                baseline[m] += amount
                pid = mapping.get(no)
                if not pid:
                    direct_n += int(m in actual)
                    continue
                partner_n += int(m in actual)
                names[c['customer_code']] = sales.customer_labels.get(c['customer_code'], c['customer_name'])
                business[m] += amount
                self.monthly[pid][m] += amount
                matched.add(no)
                if (supplier := model.partners[pid].get('supplier_pid')) and m in actual:
                    supply[supplier] += amount
                detail = dict(c, url='contract.html?' + urlencode({'no': no}), amount=_yuan(amount))
                self.contracts[pid].append(detail)
                if m in months[-3:] and amount >= 400_000_000:
                    self.events.append(dict(pid=pid, partner=model.partners[pid]['name'], title=f'{amount / 1_000_000:,.1f} 万元合同',
                                            detail=f'{no} · {c["project_name"]}', source='销售明细', kind='大额合同',
                                            polarity=1, date=f'{m[:4]}-{m[4:]}'))
        self.linked = bool(matched and actual)
        self.unmatched = [dict(contract=r['contract'], pid=r['pid'], partner=model.partners[r['pid']]['name'],
                              sheet=r.get('sheet', ''), line=r.get('line'))
                          for r in model.data['deals'] if r['contract'] not in matched]
        self.missing = len(self.unmatched)
        self.n = partner_n
        if not self.linked:
            self.period = '未匹配到销售合同'
            actual, previous = [], []
        total, bg_total = _amount(business, actual), _amount(baseline, actual)
        self.total = total
        monthly = lambda series: [_yuan(series[m]) if m in available and self.linked else None for m in months]
        complete = self.linked and len(actual) == len(periods)
        filters = dict(params, period_from=periods[0])
        qs = urlencode(filters, doseq=True)
        self.sync = dict(bg='政企与渠道' if groups else '销售明细', bg_ytd=bg_total, partner_ytd=total,
                         bg_yoy=_rate(bg_total, _amount(baseline, previous)),
                         partner_yoy=_rate(total, _amount(business, previous)),
                         direct_ytd=_yuan(_sum(baseline, actual) - _sum(business, actual)) if actual else None,
                         direct_n=direct_n if actual else None, partner_n=partner_n, missing=self.missing,
                         share=total / bg_total if bg_total and total is not None else None,
                         monthly_bg=monthly(baseline), monthly_partner=monthly(business),
                         link=dict(detail='detail.html?' + qs, overview='overview.html?' + qs), complete=complete)
        self.rows = []
        for pid, p in model.partners.items():
            contracts = self.contracts[pid]
            values = self.monthly[pid]
            linked = pid in self.monthly and bool(contracts)
            cur = [c for c in contracts if c['period'] in actual]
            customers = _customer_totals(cur, names)
            ytd = _amount(values, actual) if linked else None
            ly = _amount(values, previous) if linked else None
            share = _rate(ytd, ly)
            row = dict(_base(p), ytd=ytd, ly_ytd=ly, yoy=share, supply_ytd=_yuan(supply[pid]) if pid in supply else None,
                       customers=len(customers), top_customers=[c['name'] for c in customers[:4]],
                       last=contracts[0]['period'] if contracts else None)
            self.rows.append(row)
            self.by_pid[pid] = dict(row, customers=customers, period=self.period, months=months,
                                    monthly=monthly(values) if linked else [None] * 12,
                                    contracts=[{k: v for k, v in c.items() if k != 'fen'} for c in contracts[:30]])
            if share is not None and share <= -.5 and ly > 0 and not self.missing:
                self.events.append(dict(pid=pid, partner=p['name'], title=f'同期归属金额下降 {abs(share):.0%}',
                                        detail='先核验渠道归属和入账进度', kind='同比变化', source='销售明细',
                                        polarity=-1, date=f'{end[:4]}-{end[4:]}'))
        self.rows.sort(key=lambda x: (x['ytd'] is None, -(x['ytd'] or 0), x['pid']))
        tiers = dict(TIERS)
        if any(not p.get('tier') for p in model.partners.values()):
            tiers['未标注'] = '未标注'
        for code, label in tiers.items():
            rows = [r for r in self.rows if (r.get('tier') or '未标注') == code]
            if not rows:
                continue
            grouped = Counter()
            for r in rows:
                grouped.update(self.monthly[r['pid']])
            amount = _amount(grouped, actual)
            self.tiers.append(dict(tier=code, label=label, partners=len(rows), active=sum(bool(r['customers']) for r in rows),
                                   ytd=amount, yoy=_rate(amount, _amount(grouped, previous)),
                                   monthly=monthly(grouped), supply_ytd=_yuan(sum(supply[r['pid']] for r in rows)) if actual else None,
                                   share=amount / total if total else None))
        self.resource_rows = self._resources(model)

    def _resources(self, model):
        out = []
        for entry in model.data['resources']:
            pid = entry['pid']
            p = model.partners[pid]
            r = dict(_base(p), **{key: entry.get(key) for key in RESOURCES})
            r['source'] = '演示投入' if model.demo else f'{entry["sheet"]} 第 {entry["line"]} 行'
            r['o_people'] = len({o['emp_id'] for a in p['actions'] if a['date'] and a['days'] <= 365
                                 for o in a['ours'] if o.get('emp_id')})
            ytd = self.by_pid[pid]['ytd']
            roi = round(ytd / 10000 / r['o_mdf_wan'], 2) if ytd is not None and r['o_mdf_wan'] else None
            r.update(roi=roi, ytd=ytd, rank_no=None, index=None, quad='待补资料')
            if all(k in entry for k in tuple(RESOURCES)[:6]):
                r['_scores'] = [log1p(r['p_staff'] + .5 * r['p_certified']),
                                log1p(r['p_stock_wan'] + 3 * r['p_mkt_wan']),
                                log1p(r['p_demo'] + 8 * r['p_lab'])]
            self.resources[pid] = r
            out.append(r)
        complete = [r for r in out if '_scores' in r]
        if complete:
            bounds = [(min(vals), max(vals)) for vals in zip(*(r['_scores'] for r in complete))]
            for r in complete:
                r['index'] = round(sum((v - lo) / (hi - lo) if hi > lo else (.5 if v else 0)
                                       for v, (lo, hi) in zip(r.pop('_scores'), bounds)) * 100 / 3)
            out.sort(key=lambda r: (r['index'] is None, -(r['index'] or 0), r['pid']))
            for i, r in enumerate(out[:len(complete)], 1):
                r['rank_no'] = i
        ranked = [r for r in complete if r['ytd'] is not None and self.sync['complete'] and not self.missing]
        self.median_x = self.median_y = None
        if len(ranked) >= 2:
            self.median_x = median(r['index'] for r in ranked)
            self.median_y = median(r['ytd'] for r in ranked)
            for r in ranked:
                high = r['index'] >= self.median_x
                strong = r['ytd'] >= self.median_y and r['ytd'] > 0
                r['quad'] = ('双高' if strong else '待转化') if high else ('需绑定' if strong else '观察')
        return out

    def view(self, model):
        return dict(period=self.period, months=self.months, as_of=model.as_of, demo=model.demo, linked=self.linked,
                    median_x=self.median_x, median_y=self.median_y, resources=self.resource_rows,
                    tiers=self.tiers, rows=self.rows, sync=self.sync, unmatched=self.unmatched)

"""Rolling forecasts in cents. Each backtest uses only months available at that origin."""
from decimal import Decimal, ROUND_HALF_UP

from . import analytics, ops_store

METRICS = {'revenue': '收入', 'orders': '订货', 'cash': '回款', 'expense': '费用'}


def _mean(values):
    return int((Decimal(sum(values))/len(values)).quantize(Decimal('1'), rounding=ROUND_HALF_UP))


def predict(values):
    # Compare the same validation dates. Include seasonality only after a full prior year.
    if len(values) < 3:
        return {}
    methods = {'近三月均值': lambda xs, h: _mean(xs[-3:]), '末月持平': lambda xs, h: xs[-1]}
    if len(values) >= 18:
        methods['去年同月'] = lambda xs, h: xs[-12+h-1]
    result = []
    minimum = 12 if len(methods) == 3 else 3
    for h in (1, 2, 3):
        origins = range(max(minimum, len(values) - h - 11), len(values)-h+1)
        errors = {name: [abs(fn(values[:i], h) - values[i+h-1]) for i in origins]
                  for name, fn in methods.items()}
        selected = min(errors, key=lambda name: sum(errors[name])) if len(origins) >= 4 else '近三月均值'
        result.append(dict(value=methods[selected](values, h), method=selected, tests=len(origins),
                           mae=_mean(errors[selected]) if len(origins) >= 4 else None))
    return dict(points=result)


class Ledger:
    """Resolve each historical origin independently, including its reporting perimeter."""
    def __init__(self, fields):
        data = ops_store.snapshot()
        self.period, self.office = fields.get('period') or data['latest'], fields.get('office', '')
        self.revision = data['revision']
        self.series = data.get('forecast_series', self.revision)
        if fields.get('revision') and fields['revision'] != self.revision:
            raise ValueError('经营台账已变更，请刷新预测')
        if self.period not in data['periods'] or self.office and self.office not in data['offices']:
            raise ValueError('请选择有效的会计期和代表处')
        self.ledger, self.first = {}, {}
        self.latest = ''
        for r in data['ledger']:
            office, month = r['office'], r['period']
            if self.office and office != self.office:
                continue
            self.latest = max(self.latest, month)
            if month <= self.period:
                self.ledger.setdefault(month, {})[office] = r
                self.first[office] = min(self.first.get(office, month), month)

    def scope(self, origin):
        return sorted(o for o, first in self.first.items() if first <= origin)

    def values(self, key, origin, offices):
        values = []
        for offset in range(36):
            month = analytics._shift(origin, -offset)
            rows = self.ledger.get(month, {})
            if not offices or len(rows) < len(offices):
                break
            parts = [rows.get(o, {}).get(key) for o in offices]
            if None in parts:
                break
            values.append(sum(parts))
        values.reverse()
        return values

    def report(self):
        offices = self.scope(self.period)
        rows = []
        for key, name in METRICS.items():
            values = self.values(key, self.period, offices)
            rows.append(dict(key=key, name=name, history=values, **predict(values)))
        return dict(period=self.period, office=self.office, offices=len(offices), revision=self.revision,
                    latest=self.latest, future=[analytics._shift(self.period, h) for h in (1, 2, 3)], rows=rows)


def report(fields):
    return Ledger(fields).report()

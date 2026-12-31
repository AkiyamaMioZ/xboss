"""Sales feed shared by the cockpit, drill-down, reports and contract pages.

One read-only, in-memory SQLite snapshot per source revision. Money stays in
integer fen until serialization. Set XBOSS_SALES_CSV to replace the fixture.
"""
import csv
import hashlib
import io
import os
import random
import re
import sqlite3
from collections import defaultdict
from decimal import Decimal
from datetime import datetime
from functools import cached_property, lru_cache
from pathlib import Path
from urllib.parse import urlencode

LABELS = {
    'period': '会计期', 'contract_no': '合同号', 'rep_office': '代表处',
    'bu_lv1': '经营单元LV1', 'bu_lv2': '经营单元LV2', 'product_seg': '产品段',
    'product_name': '产品名称', 'sub_industry': '子行业', 'sub_industry_detail': '细分子行业',
    'customer_code': '最终客户编码', 'customer_name': '最终客户名称', 'project_name': '销售项目名称',
    'report_item_l2': '报表项名称二级', 'amount_cny': '报告金额CNY',
}
GROUPS = {'product_name': '产品', 'customer_name': '客户', 'project_name': '销售项目',
          'contract_no': '合同', 'rep_office': '代表处', 'bu_lv1': '经营单元',
          'sub_industry': '行业', 'product_seg': '产品段', 'report_item_l2': '报表项'}
DIMS = set(LABELS) - {'amount_cny'}
WHERES = DIMS | {'period_from', 'period_to', 'q', 'amount_min', 'amount_max'}
PATHS = {'meta', 'kpi', 'unit_yoy', 'agg', 'dist', 'customers', 'customer', 'contract', 'records', 'export'}


def _shift(period, months):
    y, m = divmod(int(period[:4]) * 12 + int(period[4:]) - 1 + months, 12)
    return f'{y:04d}{m+1:02d}'


def _period(p):
    if not re.fullmatch(r'[1-9][0-9]{3}(0[1-9]|1[0-2])', p):
        raise ValueError('会计期应为 YYYYMM')
    return p


def _fen(amount):
    # Thousands separators must delimit groups of three, never hide invalid decimals.
    if isinstance(amount, str) and re.fullmatch(r'[+-]?(?:(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{1,2})?|\.[0-9]{1,2})', amount):
        cents = Decimal(amount.replace(',', '')) * 100
        if abs(cents) <= 10**16:
            return int(cents)
    raise ValueError('金额须为有效人民币金额，最多两位小数，逗号仅用于千分位')


def _read_csv(path):
    with open(path, encoding='utf-8-sig', newline='') as f:
        reader = csv.DictReader(f)
        names = reader.fieldnames or []
        header = [key if key in names else label for key, label in LABELS.items()]
        missing = [name for name in header if name not in names]
        if missing or len(set(names)) != len(names):
            raise ValueError('请检查重复列和缺少的列 ' + '、'.join(missing))
        contracts = set()
        for row in reader:
            try:
                if None in row or any(not (row[k] or '').strip() for k in header):
                    raise ValueError('请检查列数和空字段')
                vals = [row[k].strip() for k in header]
                vals[0] = _period(vals[0].replace('-', '').replace('/', ''))
                vals[-1] = _fen(vals[-1])
                if vals[1] in contracts:
                    raise ValueError('当前合同明细要求每个合同号唯一，请勿重复导入')
                contracts.add(vals[1])
                yield vals
            except ValueError as e:
                raise ValueError(f'CSV 第 {reader.line_num} 行 {e}') from e


def _demo():
    """Fictional customers with recurring purchases, seasonality and mix shifts."""
    rng = random.Random(230317)
    sectors = (
        ('政企 BG', '金融业务部', '金融', ('银行', '保险'), '金控'),
        ('互联网 BG', '云服务业务部', '互联网', ('云服务', '数字内容'), '科技'),
        ('运营商 BG', '网络业务部', '通信', ('5G 网络', '数据中心'), '通信'),
        ('政企 BG', '制造业务部', '制造', ('汽车', '电子制造'), '智造'),
        ('政企 BG', '能源业务部', '能源', ('电力', '新能源'), '能源'),
        ('渠道与生态 BG', '渠道业务部', '商业', ('分销', '系统集成'), '数科'),
    )
    # Product family, product, accounting item, relative contract size.
    skus = (
        ('通用计算', '通用服务器', '设备收入', 1.0),
        ('通用计算', '高密度服务器', '设备收入', 1.1),
        ('智能计算', '智算服务器', '设备收入', 2.4),
        ('智能计算', '液冷集群', '设备收入', 2.9),
        ('边缘计算', '边缘一体机', '设备收入', 0.7),
        ('存储', '全闪存阵列', '设备收入', 1.2),
        ('软件', '云管理平台', '软件收入', 0.7),
        ('服务', '运维服务', '服务收入', 0.4),
        ('服务', '集成交付', '服务收入', 0.6),
    )
    offices = ('北京', '上海', '广州', '成都', '深圳', '杭州', '南京', '武汉')
    prefixes = ('澄海', '风禾', '南屿', '远拓', '星澜', '华屿', '知行', '启川', '东澜', '天青', '江岸', '蓝舟')
    customers = []
    for n in range(72):
        bg, unit, sector, children, suffix = sectors[n % len(sectors)]
        office = offices[(n + n // 6) % len(offices)] + '代表处'
        name = prefixes[n // 6] + suffix
        customers.append((office, bg, unit, sector, rng.choice(children), f'C{n+1:04d}', name,
                          rng.uniform(0.5, 1.5), rng.sample(skus, 3)))
    for m in range(35):
        p = _shift('202401', m)
        for n, (office, bg, unit, sector, child, code, name, size, usual) in enumerate(customers):
            for j in range(3):
                seg, product, item, factor = usual[j] if rng.random() < 0.8 else rng.choice(skus)
                project = name + ('算力扩容', '平台升级')[j // 2] + '项目'
                scale = (1 + m / 100) * (1.22 if int(p[4:]) % 3 == 0 else 1.0)
                if p == '202611':
                    scale *= {'智算服务器': 1.63, '通用服务器': 0.49, '全闪存阵列': 0.62}.get(product, 1)
                    scale *= {'北京代表处': 0.68, '上海代表处': 1.32}.get(office, 1.0)
                amount = round(1800000 * scale * size * factor * rng.lognormvariate(0, .61))
                yield (p, f'XF{p}{n+1:03d}{j+1}', office, bg, unit, seg, product, sector,
                       child, code, name, project, item, amount * 100)


class _Snapshot:
    def __init__(self, path, revision):
        # No writes after construction. Avoid a shared prepared-statement cache across workers.
        self.db = sqlite3.connect(':memory:', check_same_thread=False, cached_statements=0)
        self.db.row_factory = sqlite3.Row
        cols = ', '.join(f'{k} TEXT NOT NULL' for k in LABELS if k != 'amount_cny')
        self.db.execute(f'CREATE TABLE sales ({cols}, fen INTEGER, PRIMARY KEY(contract_no))')
        rows = _read_csv(path) if path else _demo()
        self.db.executemany(f'INSERT INTO sales VALUES ({",".join("?" for _ in LABELS)})', rows)
        for key in ('period', 'customer_code', 'project_name'):
            self.db.execute(f'CREATE INDEX by_{key} ON sales({key})')
        self.db.commit()
        self.db.execute('PRAGMA query_only=ON')
        self.periods = sorted(r[0] for r in self.db.execute('SELECT DISTINCT period FROM sales'))
        if not self.periods:
            raise ValueError('销售数据为空')
        self.latest = self.periods[-1]
        self.source = 'csv' if path else 'mock'
        self.updated = (datetime.fromtimestamp(revision[0] / 1e9).strftime('%Y-%m-%d %H:%M')
                        if path else '2026-11-30')
        self.revision = hashlib.sha256(f'{path}:{revision}:demo1'.encode()).hexdigest()[:16]

    def query(self, fields, params, tail=''):
        conditions, values = [], []
        for key in WHERES.intersection(params):
            arg = params[key]
            vals = [v for v in (arg if isinstance(arg, list) else [arg]) if v != '']
            if not vals:
                continue
            v = vals[0]
            if key in DIMS:
                conditions.append(f'{key} IN ({",".join("?" for _ in vals)})')
                values.extend(vals)
            elif key == 'q':
                keys = ['contract_no', 'customer_name', 'customer_code', 'project_name', 'product_name']
                conditions.append('(' + ' OR '.join(f'instr(lower({k}), lower(?))' for k in keys) + ')')
                values.extend([v] * len(keys))
            else:
                field = 'period' if key.startswith('period') else 'fen'
                op = '>=' if key.endswith(('from', 'min')) else '<='
                conditions.append(f'{field} {op} ?')
                values.append(_period(v) if field == 'period' else _fen(v))
        where = ' WHERE ' + ' AND '.join(conditions) if conditions else ''
        sql = f'SELECT {fields} FROM sales{where} {tail}'
        return [dict(r) for r in self.db.execute(sql, values)]

    def totals(self, filters):
        row = self.query('COALESCE(sum(fen),0) AS amount, count(*) AS contracts, '
                         'count(DISTINCT customer_code) AS customers, count(DISTINCT project_name) AS projects',
                         filters)[0]
        row['amount'] /= 100
        row['avg'] = row['amount'] / (row['contracts'] or 1)
        return row

    def agg(self, dims, filters, *, cents=False):
        if not 1 <= len(dims) <= 3 or not set(dims) <= DIMS or len(set(dims)) != len(dims):
            raise ValueError('请指定一至三个不同的经营维度')
        cols = ','.join(dims)
        order = 'period, amount DESC' if 'period' in dims else 'amount DESC'
        amount = 'sum(fen)' if cents else 'sum(fen)/100.0'
        return self.query(f'{cols},{amount} AS amount,count(*) AS cnt', filters,
                          f'GROUP BY {cols} ORDER BY {order},{cols}')

    def records(self, filters, order='period DESC', limit=''):
        return self.query(','.join(list(LABELS)[:-1]) + ',fen/100.0 AS amount_cny', filters,
                          f'ORDER BY {order},contract_no {limit}')

    @cached_property
    def directory(self):
        """Latest contract supplies display attributes only. Never rewrite historical rows."""
        rows = self.query('customer_code,customer_name,rep_office,sub_industry,sub_industry_detail', {}, '''
            WHERE contract_no IN (
                SELECT contract_no FROM (
                    SELECT contract_no, row_number() OVER (
                        PARTITION BY customer_code ORDER BY period DESC, contract_no DESC
                    ) AS newest FROM sales
                ) WHERE newest=1
            ) ORDER BY customer_code''')
        return {r['customer_code']: r for r in rows}

    @cached_property
    def aliases(self):
        names = defaultdict(set)
        for r in self.query('DISTINCT customer_code,customer_name', {}):
            names[r['customer_code']].add(r['customer_name'])
        return names

    @cached_property
    def customer_labels(self):
        """When names are not one-to-one, use stable codes throughout the comparison."""
        names, codes = self.aliases, defaultdict(set)
        for code, aliases in names.items():
            for name in aliases:
                codes[name].add(code)
        if all(len(v) == 1 for v in names.values()) and all(len(v) == 1 for v in codes.values()):
            return {}
        labels = {}
        for code, aliases in names.items():
            # A renamed customer keeps the same identity across accounting periods.
            name = self.directory[code]['customer_name']
            labels[code] = f'{name}（{code}）' if len(aliases) > 1 or len(codes[name]) > 1 else name
        return labels

    def grouped(self, dims, filters):
        # A display name is an attribute of the customer, never a second identity.
        if 'customer_name' not in dims:
            return self.agg(dims, filters)
        if len(dims) > 3 or len(set(dims)) != len(dims):
            raise ValueError('请指定一至三个不同的经营维度')
        keys = list(dict.fromkeys('customer_code' if d == 'customer_name' else d for d in dims))
        rows = self.agg(keys, filters)
        for r in rows:
            code = r['customer_code']
            r['customer_name'] = self.customer_labels.get(code, self.directory[code]['customer_name'])
        return rows

    @cached_property
    def all_amount(self):
        return self.totals({})['amount']

    def customers(self, params, get):
        rows = self.agg(['customer_code'], params)
        search, industry = get('search').strip().casefold(), get('industry')
        matches = []
        for rank, row in enumerate(rows, 1):
            code = row['customer_code']
            info = self.directory[code]
            if industry and info['sub_industry'] != industry:
                continue
            if search and search not in code.casefold() and not any(search in n.casefold() for n in self.aliases[code]):
                continue
            matches.append(dict(row, rank=rank, customer_name=info['customer_name'], sub_industry=info['sub_industry']))
        sort = get('sort', 'amount')
        if sort not in ('amount', 'customer_name', 'cnt'):
            raise ValueError('无效的客户排序列')
        matches.sort(key=lambda r: r[sort], reverse=get('dir') != 'asc')
        if get('size'):
            size = max(1, min(200, int(get('size'))))
            start = (max(1, int(get('page', 1))) - 1) * size
            page = matches[start:start+size]
        else:
            top = max(int(get('top', 0)), 0)
            page = matches[:top] if top else matches
        return dict(rows=page, total=len(matches), revision=self.revision)

    @cached_property
    def meta(self):
        options = {k: [r[k] for r in self.agg([k], {})] for k in LABELS if k in DIMS and k != 'contract_no'}
        hierarchy = {}
        for child, parent in [('bu_lv2', 'bu_lv1'), ('product_name', 'product_seg'),
                              ('sub_industry_detail', 'sub_industry')]:
            by_parent = defaultdict(list)
            for row in self.agg([parent, child], {}):
                by_parent[row[parent]].append(row[child])
            hierarchy[child] = {'parent': parent, 'map': dict(by_parent)}
        fields = [dict(key=k, label=v, role='metric' if k == 'amount_cny' else 'id' if k == 'contract_no' else 'dim')
                  for k, v in LABELS.items()]
        return dict(periods=self.periods, fields=fields, options=options, hierarchy=hierarchy,
                    customer_labels=self.customer_labels,
                    updated_at=self.updated, source=self.source, revision=self.revision)


def _signature(path):
    # Atomic replacement and some copy tools can preserve size and modification time.
    st = Path(path).stat()
    return st.st_mtime_ns, st.st_ctime_ns, st.st_dev, st.st_ino, st.st_size


@lru_cache(maxsize=1)
def _load(path, revision):
    db = _Snapshot(path, revision)
    if path and _signature(path) != revision:
        raise ValueError('读取期间销售数据已更新，请重新打开分析')
    return db


def _data():
    path = os.environ.get('XBOSS_SALES_CSV')
    return _load(path, _signature(path) if path else 0)


def _export(rows):
    def safe(value):
        if isinstance(value, str) and value.lstrip().startswith(('=', '+', '-', '@')):
            return "'" + value
        return value
    out = io.StringIO(newline='')
    writer = csv.writer(out)
    writer.writerow(LABELS.values())
    writer.writerows([safe(row[key]) for key in LABELS] for row in rows)
    return out.getvalue().encode('utf-8-sig')


def sales(path, params):
    """Existing dashboard API. params is the result of urllib.parse.parse_qs."""
    db = _data()
    def get(key, default=''):
        v = params.get(key, default)
        return v[0] if isinstance(v, list) and v else v

    if path == 'export' and not get('revision'):
        raise ValueError('导出需要明细的数据版本，请重新查询后再导出')
    if 'revision' in params and params['revision'] not in (db.revision, [db.revision]):
        raise ValueError('销售数据已更新，请重新打开分析并核对明细')
    if path == 'meta':
        return db.meta
    if path in ('kpi', 'unit_yoy'):
        start, end = get('period_from', db.periods[0]), get('period_to', db.latest)
        prev = dict(params, period_from=_shift(_period(start), -12), period_to=_shift(_period(end), -12))
        if start > end:
            raise ValueError('开始会计期须早于或等于结束会计期')
        complete = _complete(db, dict(period_from=start, period_to=end)) and _complete(db, prev)
        if path == 'unit_yoy':
            scope = dict(params, period_from=start, period_to=end)
            if complete:
                current, previous, parts = _comparison(db, scope, 'bu_lv2', 'yoy')
            else:
                current, previous = db.totals(scope)['amount'], None
                parts = [dict(name=r['bu_lv2'], cur=r['amount'], ly=None, cnt=r['cnt'])
                         for r in db.agg(['bu_lv2'], scope)]
            rows = [dict(k=r['name'], cur=r['cur'], prev=r['ly'], g=_rate(r['cur'], r['ly']),
                         prior_only=not r['cnt']) for r in parts]
            rows.sort(key=lambda r: (r['g'] is None, r['g'] or 0, r['k']))
            return dict(current=current, previous=previous, rate=_rate(current, previous), rows=rows)
        return {'current': db.totals(params), 'previous': db.totals(prev) if complete else None}
    if path == 'customers':
        return db.customers(params, get)
    if path == 'agg':
        dims = get('dims').split(',')
        rows = db.grouped(dims, params)
        top = max(int(get('top', 0)), 0)
        result = {'rows': rows[:top] if top else rows}
        if top and 'customer_code' in dims:
            result['total_amount'] = db.totals(params)['amount']
        return result
    if path == 'dist':
        buckets = ['50万以下', '50–100万', '100–500万', '500–1000万', '1000–5000万', '5000万以上']
        rows = [dict(bucket=b, amount=0, cnt=0) for b in buckets]
        bounds = [500000, 1000000, 5000000, 10000000, 50000000]
        bands = ' '.join(f'WHEN fen<{v*100} THEN {i}' for i, v in enumerate(bounds))
        for row in db.query(f'CASE {bands} ELSE 5 END AS band,sum(fen)/100.0 AS amount,count(*) AS cnt',
                            params, 'GROUP BY band'):
            idx = row.pop('band')
            rows[idx].update(row)
        return {'rows': rows}
    if path in ('records', 'export'):
        sort = get('sort', 'period')
        if sort not in LABELS:
            raise ValueError('无效的排序列')
        order = ('fen' if sort == 'amount_cny' else sort) + (' ASC' if get('dir') == 'asc' else ' DESC')
        if path == 'export':
            return _export(db.records(params, order))
        size = max(1, min(200, int(get('size', 20))))
        page = max(1, min(10**9, int(get('page', 1))))
        rows = db.records(params, order, f'LIMIT {size} OFFSET {(page-1)*size}')
        return {'rows': rows, 'total': db.totals(params), 'revision': db.revision}
    if path == 'customer':
        code = get('code')
        scope = {key:params[key] for key in ('period_from', 'period_to', 'bu_lv1', 'rep_office') if key in params}
        filters = dict(scope, customer_code=code)
        records = db.records(filters) if code else []
        if not records:
            return {'info': None}
        info = dict(db.directory[code])
        info.update(first_period=records[-1]['period'], last_period=records[0]['period'],
                    bu_lv2s=','.join(sorted({r['bu_lv2'] for r in records})),
                    rep_offices=','.join(sorted({r['rep_office'] for r in records})))
        def by(key):
            return [dict(k=r[key], amount=r['amount'], cnt=r['cnt']) for r in db.agg([key], filters)]
        totals = db.totals(filters)
        denominator = db.totals(scope)['amount'] if scope else db.all_amount
        return dict(info=info, totals=totals, share=totals['amount']/denominator if denominator else None,
                    trend=by('period'), product_seg=by('product_seg'),
                    report_item=by('report_item_l2'), contracts=records)
    if path == 'contract':
        no = get('no')
        rows = db.records({'contract_no': no}) if no else []
        if not rows:
            return {'record': None}
        row = rows[0]
        def similar(key):
            return [r for r in db.records({key: row[key]}) if r['contract_no'] != no][:30]
        return dict(record=row, customer_totals=db.totals({'customer_code': row['customer_code']}),
                    same_customer=similar('customer_code'), same_project=similar('project_name'))
    raise ValueError('未知的经营接口')


def _money(v):
    if v is None:
        return '无数据'
    if abs(v) >= 1e8:
        return f'{v/1e8:.2f} 亿'
    if abs(v) >= 1e4:
        return f'{v/1e4:.2f} 万'
    return f'{v:.2f} 元'


def _month(p):
    return f'{p[:4]} 年 {int(p[4:])} 月'


def _rate(cur, prev):
    return None if not prev else (cur - prev) / abs(prev)


def _percent(rate):
    return '无可比基数' if rate is None else f'{rate:.2%}'


def revenue_scope(meta, filters):
    """Intersect the selected report items with identifiable revenue accounts."""
    items = meta['options']['report_item_l2']
    selected = filters.get('report_item_l2', items)
    if isinstance(selected, str):
        selected = [selected]
    included = [item for item in items if item in selected and item.endswith('收入')
                and not re.search('成本|费用|非收入|未确认收入|待确认收入|递延收入', item)]
    if not included:
        raise ValueError('当前范围未识别到收入科目，请核对报表项或明确查询报告金额。')
    if included == items and 'report_item_l2' not in filters:
        return filters
    return dict(filters, report_item_l2=included[0] if len(included) == 1 else included)


def _detail(filters, db):
    version = {'revision': db.revision} if db.source == 'csv' else {}
    if filters.get('contract_no'):
        return 'contract.html?' + urlencode({'no': filters['contract_no'], **version})
    return 'detail.html?' + urlencode({**filters, **version}, doseq=True)


def summary(db=None):
    db = db or _data()
    p = db.latest
    start = p[:4] + '01'
    missing = [_shift(start, i) for i in range(int(p[4:])) if _shift(start, i) not in db.periods]
    ytd = None if missing else db.totals({'period_from': start, 'period_to': p})['amount']
    prior = db.totals({'period_from': _shift(start, -12), 'period_to': _shift(p, -12)})['amount']
    full = db.totals({'period_from': _shift(start, -12), 'period_to': _shift(start, -1)})['amount']
    monthly = [[r['period'], r['amount']] for r in db.agg(['period'], {})][-24:]
    same_period = _complete(db, dict(period_from=_shift(start, -12), period_to=_shift(p, -12)))
    full_year = _complete(db, dict(period_from=_shift(start, -12), period_to=_shift(start, -1)))
    return dict(latest_period=p, latest_label=_month(p), ytd=ytd, ytd_complete=not missing, ytd_missing=missing,
                ytd_yoy=_rate(ytd, prior) if not missing and same_period else None,
                ytd_vs_last_full=ytd / full if not missing and full and full_year else None, monthly=monthly, source=db.source,
                revision=db.revision, month=monthly[-1][1],
                month_mom=_rate(monthly[-1][1], dict(monthly).get(_shift(p, -1))))


def _normalize(db, subject):
    if not isinstance(subject, dict) or not isinstance(subject.get('filters', {}), dict):
        raise ValueError('需要有效的分析对象和筛选条件')
    if subject.get('revision') and subject['revision'] != db.revision:
        raise ValueError('数据已更新，请重新打开分析以核对最新金额。')
    if subject.get('type') == 'idea' and 'filters' not in subject:
        candidate = next((q for q in candidates(db) if q['id'] == subject.get('id')), None)
        if not candidate:
            raise ValueError('这条洞察已过期，请刷新首页')
        subject = {**candidate['subject'], 'from': '今日点子'}
    filt = {}
    for key, val in subject.get('filters', {}).items():
        if isinstance(val, list) and key in DIMS - {'period', 'contract_no', 'project_name', 'customer_code'}:
            if not 1 <= len(val) <= 100 or any(not isinstance(v, str) or not 0 < len(v) <= 300 for v in val):
                raise ValueError('无法识别多选筛选条件')
            filt[key] = list(dict.fromkeys(val))
            continue
        if key not in WHERES - {'period'} or not isinstance(val, str) or len(val) > 300:
            raise ValueError('无法识别该筛选条件')
        if val:
            filt[key] = val
    if 'amount_min' in filt and 'amount_max' in filt and _fen(filt['amount_min']) > _fen(filt['amount_max']):
        raise ValueError('合同金额下限不能高于上限')
    dim, val = subject.get('dim'), subject.get('value')
    if 'filters' not in subject and isinstance(dim, str) and dim in DIMS and isinstance(val, str) and val:
        filt[dim] = val
    end = filt.setdefault('period_to', filt.get('period_from', db.latest))
    start = filt.setdefault('period_from', end)
    if _period(start) > _period(end):
        raise ValueError('开始会计期须早于或等于结束会计期')
    if start < db.periods[0] or end > db.latest:
        raise ValueError('所选会计期超出了当前数据范围')
    compare = subject.get('compare', 'mom')
    group = subject.get('group', 'product_name')
    if not isinstance(group, str) or group not in GROUPS or compare not in ('mom', 'yoy'):
        raise ValueError('未知的对比口径或下钻维度')
    clean = {k: subject[k][:300] for k in ('id', 'qid', 'title', 'from', 'rule', 'value', 'segment')
             if isinstance(subject.get(k), str)}
    clean.setdefault('title', f'{GROUPS[group]}报告金额变化')
    target = subject.get('share_target')
    if isinstance(target, str) and 0 < len(target) <= 300 and '占比' in clean['title']:
        clean['share_target'] = target
    return dict(clean, type='sales', filters=filt, group=group, dim=group, compare=compare, revision=db.revision)


def _previous(filters, compare):
    start, end = filters['period_from'], filters['period_to']
    n = (int(end[:4]) - int(start[:4])) * 12 + int(end[4:]) - int(start[4:]) + 1
    months = 12 if compare == 'yoy' else n
    return dict(filters, period_from=_shift(start, -months), period_to=_shift(end, -months))


def _complete(db, filters):
    start, end = filters['period_from'], filters['period_to']
    n = (int(end[:4]) - int(start[:4])) * 12 + int(end[4:]) - int(start[4:]) + 1
    return sum(start <= p <= end for p in db.periods) == n


def _comparison(db, filters, group, compare):
    """Full outer comparison so a prior-only customer still contributes to the decline."""
    before = _previous(filters, compare)
    if not _complete(db, filters):
        raise ValueError('所选范围缺少会计期，请调整起止时间')
    labels = db.customer_labels if group == 'customer_name' else {}
    key = 'customer_code' if labels else group
    present = {r[key]: r for r in db.agg([key], filters, cents=True)}
    available = _complete(db, before)
    previous = {r[key]: r for r in db.agg([key], before, cents=True)} if available else {}
    cur = sum(r['amount'] for r in present.values())
    prev = sum(r['amount'] for r in previous.values()) if available else None
    parts = []
    for identity in sorted(present.keys() | previous.keys()):
        name = labels.get(identity, identity)
        a = present.get(identity, {}).get('amount', 0)
        b = previous.get(identity, {}).get('amount', 0) if available else None
        delta = (a - b) / 100 if available else None
        share, old = a / cur if cur else None, b / prev if prev else None
        change = share - old if share is not None and old is not None else None
        parts.append(dict(name=name, cur=a / 100, ly=b / 100 if available else None, delta=delta, share=share, prev_share=old,
                          share_change=change, cnt=present.get(identity, {}).get('cnt', 0),
                          prev_cnt=previous.get(identity, {}).get('cnt', 0) if available else None))
        if labels:
            parts[-1]['customer_code'] = identity
    parts.sort(key=lambda r: -abs(r['delta'] if available else r['cur']))
    return cur / 100, prev / 100 if available else None, parts


def _row_filter(group, row):
    if 'customer_code' in row:
        return {'customer_code': row['customer_code']}
    return {group: row['name']}


def _next(group, filt):
    pipeline = ['product_name', 'customer_name', 'project_name', 'contract_no']
    if group in pipeline:
        pipeline = pipeline[pipeline.index(group)+1:]
    return next((key for key in pipeline if key not in filt), None)


def _trend(db, filt):
    end = filt['period_to']
    start = max(db.periods[0], _shift(end, -11))
    if filt['period_from'] != end:
        start = max(start, filt['period_from'])
    rows = db.agg(['period'], dict(filt, period_from=_shift(start, -12), period_to=end))
    totals = {r['period']: r['amount'] for r in rows}
    def amount(p):
        return totals.get(p, 0) if p in db.periods else None
    return [dict(period=p, cur=amount(p), ly=amount(_shift(p, -12)))
            for p in db.periods if start <= p <= end]


def _scope(filt):
    items = []
    for key, value in filt.items():
        if key in ('period_from', 'period_to'):
            continue
        if key in ('amount_min', 'amount_max'):
            op = '≥' if key == 'amount_min' else '≤'
            items.append(f'单笔金额 {op} {Decimal(_fen(value))/100:,.2f} 元')
        else:
            items.append('、'.join(value) if isinstance(value, list) else value)
    return ' · '.join(items) or '全部经营数据'


def drill(subject):
    db = _data()
    subject = _normalize(db, subject)
    filt, group, compare = subject['filters'], subject['group'], subject['compare']
    start, end = filt['period_from'], filt['period_to']
    period = _month(start) + (' 至 ' + _month(end) if start != end else '')
    label = '同比' if compare == 'yoy' else '环比'
    previous_label = '上年同期' if compare == 'yoy' else ('上月' if start == end else '上期')
    previous = _previous(filt, compare)
    cur, prev, parts = _comparison(db, filt, group, compare)
    if 'contract_no' in filt and not parts:
        raise ValueError('合同与当前筛选条件不匹配，请核对合同号、月份或其他条件')
    title = subject['title']
    metric, target = 'delta', subject.get('share_target')
    if '占比' in title:
        if re.search('变化|变动|同比|环比|升|增|降|减少|回落|下滑', title):
            metric = 'share_change'
            parts.sort(key=lambda r: -abs(r['share_change'] or 0))
        else:
            metric = 'share'
            direction = 1 if re.search('最低|最小|从低到高', title) else -1
            parts.sort(key=lambda r: (not r['cnt'], direction * (r['share'] or 0)))
        if target:
            if not any(r['name'] == target for r in parts):
                raise ValueError('当前范围没有该对象的记录，请调整会计期或筛选条件')
            parts.sort(key=lambda r: r['name'] != target)
    elif re.search(r'拖累|下滑|回落|下降|减少|风险|降幅', title):
        parts.sort(key=lambda r: r['delta'] or 0)
    elif re.search(r'增长|增量|拉动|上升|上涨|增加', title):
        parts.sort(key=lambda r: -(r['delta'] or 0))
    elif group == 'contract_no' or '金额最高' in title:
        parts.sort(key=lambda r: (not r['cnt'], -r['cur']))
    delta = round(cur - prev, 2) if prev is not None else None
    for part in parts:
        name = part['name']
        selected = _row_filter(group, part)
        filters = dict(filt, **selected)
        part['detail_url'] = _detail(filters if part['cnt'] else dict(previous, **selected), db)
        nxt = _next(group, filters)
        part['subject'] = dict(subject, filters=filters, group=nxt, dim=nxt, value=name,
                               title=f'{name}的{GROUPS[nxt]}表现如何？') if nxt else None

    facts = []
    def fact(title, value, url, note, text=None):
        fid = 'F' + str(len(facts) + 1)
        page = '合同详情' if url.startswith('contract.') else '合同明细'
        facts.append(dict(id=fid, label=title, value=value, text=text or _money(value), note=note,
                          source=dict(page=page, url=url)))
        return fid

    detail = _detail(filt, db)
    fact('本期报告金额', cur, detail, '按当前筛选汇总报告金额（人民币）')
    fact(previous_label + '金额', prev, _detail(previous, db) if prev is not None else detail,
         _month(previous['period_from']) + ' 至 ' + _month(previous['period_to']) if prev is not None else '对比期缺少数据')
    sign = '+' if delta is not None and delta > 0 else ''
    fact(label + '变动额', delta, detail, '本期报告金额减对比期报告金额', sign + _money(delta))
    fact(label + '变化率', _rate(cur, prev), detail, '变动额除以对比期金额绝对值',
         (sign if prev else '') + _percent(_rate(cur, prev)))
    # The two angles cite the very same numbered facts and filters.
    highlights = {}
    # A unique contract number cannot recur in another period. Its absence
    # alone cannot establish loss of business or growth.
    if parts and prev is not None and metric == 'delta' and group != 'contract_no':
        for kind, select in [('growth', max), ('risk', min)]:
            r = select(parts, key=lambda x: x['delta'])
            if (kind == 'growth' and r['delta'] > 0) or (kind == 'risk' and r['delta'] < 0):
                fid = fact(r['name'] + '变动额', r['delta'], r['detail_url'],
                           '本期与对比期报告金额之差。仅对比期有记录时，链接指向对比期。')
                highlights[kind] = {'name': r['name'], 'id': fid}
    if parts and (metric == 'share' or target):
        row = parts[0]
        name, url = row['name'], row['detail_url']
        point = {'name': name, 'amount': fact(name + '本期金额', row['cur'], url, '该项在本期的报告金额')}
        if row['share'] is not None:
            point['share'] = fact(name + '本期占比', row['share'], url, '该项金额除以当前范围全部报告金额',
                                  _percent(row['share']))
        if row['share_change'] is not None:
            change = row['share_change']
            point['change'] = fact(name + '占比变动', change, url, '本期占比减对比期占比',
                                   f'{change * 100:+.2f} 个百分点')
        highlights['point'] = point
    elif metric == 'share_change':
        comparable = [r for r in parts if r['share_change'] is not None]
        if comparable:
            for kind, select in [('gain', max), ('loss', min)]:
                r = select(comparable, key=lambda x: x['share_change'])
                change = r['share_change']
                if (kind == 'gain' and change > 0) or (kind == 'loss' and change < 0):
                    fid = fact(r['name'] + '占比变动', change, r['detail_url'],
                               '两期各以当前范围内的报告金额为分母，计算占比之差',
                               f'{change * 100:+.2f} 个百分点')
                    highlights[kind] = {'name': r['name'], 'id': fid}
    elif 'growth' in highlights and 'risk' in highlights:
        # A positive headline may mask declines; negative totals can also hide growth.
        for kind, direction in [('positive', 1), ('negative', -1)]:
            subtotal = round(sum(r['delta'] for r in parts if r['delta'] * direction > 0), 2)
            title = '增长项变动合计' if direction > 0 else '下降项变动合计'
            highlights[kind] = fact(title, subtotal, detail, f'按{GROUPS[group]}计算变动额后，仅汇总同方向的变动')
    top = max((r for r in parts if r['cnt']), key=lambda r: r['cur'], default=None)
    if top and 'point' not in highlights:
        name = top['name']
        fid = fact(name + '本期金额', top['cur'], top['detail_url'], '当前分组中本期报告金额最高')
        highlights['top'] = {'name': name, 'id': fid}
        if top['share'] is not None:
            fid = fact(name + '本期占比', top['share'], top['detail_url'], '该项金额占当前筛选总额的比例',
                       _percent(top['share']))
            highlights['share'] = {'name': name, 'id': fid}

    scope = _scope(filt)
    scope_info = dict(dim=group, value=subject.get('value', ''), domain='经营', segment=subject.get('segment', ''))
    return dict(title=subject['title'], subject=subject, scope_info=scope_info, scope=scope, period=period,
                detail_url=detail, facts=facts, kpis=facts[:4], highlights=highlights, source=db.source,
                groups=GROUPS, group_label=GROUPS[group], compare_label=label, previous_filters=previous,
                chart=dict(trend=_trend(db, filt), composition=parts, metric=metric,
                           comp_label=GROUPS[group] + (label + '贡献' if metric == 'delta' else '占比')),
                revision=db.revision)


def answers(d):
    """Local explanations: cite exact values from the snapshot without inventing causes."""
    facts = {f['id']: f['text'] + '[' + f['id'] + ']' for f in d['facts']}
    hints, label = d['highlights'], d['compare_label']
    cur = '本期报告金额 ' + facts['F1'] + '。'
    if d['facts'][1]['value'] is None:
        change = '缺少完整对比期，暂不能判断增减。'
    else:
        change = label + '变动 ' + facts['F3'] + '。'
    if 'point' in hints:
        point = hints['point']
        title = point['name'] + '的金额占比'
        growth = cur + point['name'] + '本期金额 ' + facts[point['amount']]
        growth += '，占比 ' + facts[point['share']] + '。' if 'share' in point else '。本期总额为零，无法计算占比。'
    elif 'gain' in hints:
        g = hints['gain']
        title = g['name'] + '占比提升最多'
        growth = cur + g['name'] + '金额占比' + label + '变动 ' + facts[g['id']] + '。'
    elif 'growth' in hints:
        g = hints['growth']
        title = g['name'] + '增量最大'
        gains = '增长项合计增加 ' + facts[hints['positive']] + '，其中' if 'positive' in hints else ''
        growth = cur + change + gains + g['name'] + '贡献增量 ' + facts[g['id']] + '。'
    elif 'top' in hints:
        g = hints['top']
        title = g['name'] + '本期金额最高'
        growth = cur + g['name'] + '贡献 ' + facts[g['id']] + '。' + change
    else:
        title, growth = '本期没有匹配合同', cur + change + '可扩大筛选范围再核查。'
    if 'point' in hints:
        rtitle = '核对占比与金额的变化'
        risk = change
        if 'change' in point:
            risk += point['name'] + '占比' + label + '变动 ' + facts[point['change']] + '。请结合总额变化判断。'
        else:
            risk += '对比期报告金额 ' + facts['F2'] + '。两期缺少可比的占比基数。'
    elif 'loss' in hints:
        r = hints['loss']
        rtitle = r['name'] + '占比回落最多'
        risk = change + r['name'] + '金额占比' + label + '变动 ' + facts[r['id']] + '。占比下降可能受其他业务放量影响，需结合金额判断。'
    elif 'risk' in hints:
        r = hints['risk']
        rtitle = '留意' + r['name'] + '的回落'
        losses = '下降项合计变动 ' + facts[hints['negative']] + '，其中' if 'negative' in hints else ''
        risk = change + losses + r['name'] + '变动 ' + facts[r['id']] + '，是最大的负向贡献。'
    elif 'share' in hints:
        r = hints['share']
        rtitle = '关注金额集中度'
        risk = r['name'] + '占本期金额的 ' + facts[r['id']] + '。请核对大额项目是否集中确认，再判断后续可持续性。'
    else:
        rtitle = '先核对数据覆盖范围'
        risk = '对比期报告金额 ' + facts['F2'] + '。请先确认报表项、会计期和项目范围，避免把缺数解读成业务变化。'
    return [dict(angle='growth', angle_label='增长来源', title=title, text=growth),
            dict(angle='risk', angle_label='风险提示', title=rtitle, text=risk)]


def candidates(db=None):
    """Compute candidate questions from the most recent posted month.

    IDs stay stable across calendar days. Only the dataset and the selected
    scope determine the actual signal. The ranking layer personalizes order.
    """
    db = db or _data()
    p = db.latest
    out = []
    base = dict(period_from=p, period_to=p)
    try:
        revenue = revenue_scope(db.meta, base)
    except ValueError:
        revenue = None

    def add(group, compare, kind, weight, prompt, **extra):
        if revenue is None and kind != 'amount':
            return
        filt = dict(base if kind == 'amount' else revenue, **extra)
        cur, prev, rows = _comparison(db, filt, group, compare)
        if not rows:
            return
        sign = '环比' if compare == 'mom' else '同比'
        if kind == 'share':
            rows = [row for row in rows if row['share_change'] is not None]
            if not rows:
                return
            hit = max(rows, key=lambda r: abs(r['share_change']))
            change = hit['share_change']
            if abs(change) < .00005:
                return
            num = f'{100 * change:+.2f} 个百分点'
            label = '收入占比' + sign + '变化'
            anomaly = min(1., abs(change) * 10)
        elif kind == 'amount':
            hit = max((r for r in rows if r['cnt']), key=lambda r: r['cur'], default=None)
            if not hit:
                return
            num = _money(hit['cur'])
            label, anomaly = '本期报告金额', .4
        else:
            if prev is None:
                return
            hit = (min if kind == 'fall' else max)(rows, key=lambda r: r['delta'])
            if (kind == 'fall' and hit['delta'] >= 0) or (kind == 'rise' and hit['delta'] <= 0):
                return
            num = _money(hit['delta'])
            label = sign + '变动额'
            anomaly = min(1., abs(hit['delta']) / max(abs(prev), abs(cur), 1) * 10)
        value = hit['name']
        title = value + label + ' ' + num
        evidence = {label: num, '当期金额': _money(hit['cur'])} if kind != 'amount' else {label: num}
        rule = f'{group}.{compare}.{kind}'
        qid = rule
        if extra:
            qid += '.' + hashlib.sha256(urlencode(extra).encode()).hexdigest()[:10]
        subject = dict(type='sales', id=qid, qid=qid, group=group, dim=group, rule=rule, revision=db.revision,
                       title=prompt, compare=compare, filters=filt, value=value)
        score = round(min(1., weight + .06 * anomaly), 4)
        out.append(dict(id=qid, qid=qid, score=score, subject=subject, dim=group, value=value,
                        rule=rule, domain='经营', segment=extra.get('rep_office', ''), title=value + label,
                        type={'fall': 'risk', 'rise': 'good'}.get(kind, 'chance'), kpi='报告金额',
                        text=prompt, why=title, evidence=evidence, anomaly=anomaly, period=p, ask=prompt,
                        num=num, note=_month(p), detail=title + '。可对照合同明细核实构成。',
                        link=dict(page='detail.html', label='合同明细', params={**(filt if hit['cnt'] else _previous(filt, compare)),
                                                                      **_row_filter(group, hit), 'revision': db.revision})))

    add('product_name', 'mom', 'fall', .94, '哪个产品拖累了本月收入？')
    add('customer_name', 'yoy', 'rise', .90, '哪些客户贡献了最多同比增量？')
    add('rep_office', 'mom', 'share', .83, '哪个代表处的收入占比变化最大？')
    add('sub_industry', 'mom', 'rise', .77, '哪些行业的收入环比增长？')
    add('bu_lv1', 'yoy', 'fall', .73, '哪些经营单元的收入同比下滑？')
    add('product_seg', 'yoy', 'share', .72, '各产品段的收入占比有何变化？')
    add('report_item_l2', 'mom', 'fall', .71, '哪些报表项的收入环比减少？')

    # A scoped question preserves all three accounting filters while drilling.
    offices = _comparison(db, revenue, 'rep_office', 'mom')[2] if revenue else []
    if offices:
        office = offices[0]['name']
        by_item = db.agg(['report_item_l2'], {**revenue, 'rep_office': office})
        if by_item:
            item = by_item[0]['report_item_l2']
            add('customer_name', 'mom', 'fall', .79, f'{office}哪些客户的{item}环比减少？',
                rep_office=office, report_item_l2=item)
        add('product_name', 'yoy', 'rise', .68, f'{office}哪些产品带来同比增量？', rep_office=office)
    # A single-period CSV has no growth evidence. Offer only observable totals.
    if len(out) < 4:
        for group in ('product_name', 'customer_name', 'rep_office', 'sub_industry'):
            add(group, 'mom', 'amount', .5, f'本月哪个{GROUPS[group]}的报告金额最高？')
    return sorted(out, key=lambda q: -q['score'])

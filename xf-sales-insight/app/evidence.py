"""Read-only drill-downs for the two ledger tables. Never include these rows in the home feed."""
from . import hr_model


def _table(meta, title, headers, rows):
    return dict(source=meta['source'], as_of=meta['as_of'], name=meta['name'],
                title=title, headers=headers.split(), rows=list(rows))


def _filters(query, revision):
    values = {k: v[0] for k, v in query.items() if v}
    if values.get('from_snapshot') and values['from_snapshot'] != revision:
        raise ValueError('台账版本已变更，请返回问题重新核对。')
    return values


def _percent(n):
    return None if n is None else f'{n:.1%}'


_DIMENSIONS = {
    'age_dist': 'age_band', 'edu_share': 'edu', 'tenure_dist': 'tenure_band',
    'grade_dist': 'grade', 'position_rank': 'position', 'dept_headcount': 'dept',
    'recruit_mix': 'recruit_type,recruit_scene', 'dept_grade_heatmap': 'dept,grade',
}


def hr_rows(state, query):
    f = _filters(query, state.base)
    m, meta = state.model, state.meta
    sheet = f.get('sheet')
    if sheet == 'plan':
        return _table(meta, '业务线收入进度', '业务线 事业群 累计收入（万元） 进度目标（万元） 达成率',
                      ([r['line'], r['bg'], r['actual_rev'], r['progress_target'], _percent(r['attain'])]
                       for r in m.plan(query)['lines'] if not f.get('sel') or r['line'] == f['sel']))
    if sheet == 'position':
        return _table(meta, '岗位人效', '岗位 产出口径 在岗人数 年化人均（万元） 预期人均（万元） 达成率',
                      ([r['position'], r['metric'], r['heads'] + r['partners'], r['per_head'],
                        r['expected'], _percent(r['attain'])] for r in m.efficiency(query)['rows']
                       if not f.get('pos') or r['position'] == f['pos']))
    if sheet == 'module':
        dims = _DIMENSIONS.get(f.get('id', 'dept_headcount'))
        if not dims:
            raise ValueError('未知人员统计维度')
        keys = dims.split(',')
        labels = ' '.join(hr_model.DIMENSIONS[k] for k in keys)
        groups = m.structure('agg', dict(query, dims=[dims]))['rows']
        return _table(meta, '在岗人数', labels + ' 在岗 正式 合作',
                      ([*(r[k] for k in keys), r['cnt'], r['formal'], r['partners']]
                       for r in sorted(groups, key=lambda r: -r['cnt'])))
    if sheet in ('roster', 'people'):
        rows = [p for p in m.people if all(not f.get(k) or f[k] == p[field] for k, field in
                                           [('dept', 'dept'), ('role', 'role'), ('line', 'bp_line')])]
        if sheet == 'roster':
            return _table(meta, '正式员工盘点评价', '部门 工号 姓名 岗位 评价资料',
                          ([p['dept'], p['emp_id'], p['name'], p['position'],
                            '齐备' if hr_model._rated(p) else '待补充'] for p in rows
                           if p['emp_type'] == '正式' and (f.get('tier') != 'none' or not hr_model._rated(p))))
        if f.get('tag') == '待核对上级':
            rows = m._missing_managers(rows)
        return _table(meta, '组织关系', '部门 工号 姓名 岗位 角色 直接上级',
                      ([p['dept'], p['emp_id'], p['name'], p['position'], p['role'],
                        m.by_id.get(p.get('mgr_id'), {}).get('name')] for p in rows))
    raise ValueError('未知人力明细')


def partner_rows(model, query, uid):
    meta = model.meta
    f = _filters(query, meta['revision'] + '.' + model.dependency)
    sheet = f.get('sheet')
    if sheet == 'relation':
        return _table(meta, '伙伴关系与动作', '伙伴 负责人 工号 高层关系 待核实动作',
                      ([r['name'], (r['owner'] or {}).get('name'), (r['owner'] or {}).get('emp_id'),
                        r['hi'], '、'.join(o['label'] for o in r['overdue']
                                        if not f.get('action') or f['action'] == o['kind'])]
                       for r in model.relations(query)['rows']))
    if sheet == 'people':
        rows = model.people_view(uid)['rows']
        if f.get('stale') == '1':
            rows = [r for r in rows if r['status'] != '已离任' and
                    (not r['last'] or (r['days'] or 0) > 180)]
        return _table(meta, '关键人物联系记录', '伙伴 姓名 层级 在任状态 最近联系',
                      ([r['partner'], r['name'], r['level'], r['status'], r['last']] for r in rows
                       if (not f.get('level') or r['level'] == f['level']) and
                       (not f.get('contact') or (f['contact'] == 'absent') == (not r['last']))))
    if sheet == 'watch':
        return _table(meta, '生效名单命中', '伙伴 业务类型 名单范围 核对优先级 核对内容',
                      ([r['partner'], r['kind'], r['scope'], r['severity'], r['text']] for r in model.hits
                       if not f.get('hit') or r['kind'] == f['hit']))
    if sheet == 'map':
        return _table(meta, '项目渠道核对', '客户 渠道 伙伴匹配 产品 阶段',
                      ([r.get('customer'), r.get('channel'), '已匹配' if r.get('pid') else '待核对',
                        r.get('product'), r.get('stage')] for r in model.opps
                       if not f.get('matched') or bool(r.get('pid')) == (f['matched'] == '1')))
    if sheet == 'business':
        biz = model.biz.view(model)
        if f.get('tab') == 'resources':
            return _table(meta, '投入与签约', '伙伴 分类 投入指数 归属金额（元）',
                          ([r['name'], r['quad'], r['index'], r['ytd']] for r in biz['resources']
                           if not f.get('quad') or r['quad'] == f['quad']))
        return _table(meta, '合同归属', '伙伴 认证级别 本年归属（元） 上年同期（元）',
                      ([r['name'], r['tier'] or '未标注', r['ytd'], r['ly_ytd']] for r in biz['rows']
                       if not f.get('tier') or (r['tier'] or '未标注') == f['tier']))
    raise ValueError('未知伙伴明细')

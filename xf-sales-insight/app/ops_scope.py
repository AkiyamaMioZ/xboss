"""经营提问的会计月和代表处范围。上层已提取业务编号，范围不交给模型猜。"""
from functools import lru_cache
import re
import unicodedata

from .analytics import _shift
from .ops_amounts import _fields as _amount_fields


def _compact(text):
    plain = unicodedata.normalize('NFKC', text).casefold()
    return re.sub(r'\s+', '', plain).translate(str.maketrans('–—‐‑−', '-----'))


_DIGITS = '零〇○一二三四五六七八九两'
_TRANS = str.maketrans(_DIGITS, '0001234567892')
_YEAR = rf'[0-9{_DIGITS}]'
_NUM = rf'[0-9{_DIGITS}十]'
_MONTH = rf'{_NUM}{{1,3}}'
# 一串数字可能碰巧是有效年月。带金额单位或货币符号的值只交给指标筛查。
_AMOUNT = r'(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?'
_THRESHOLD = re.compile(
    rf'(?:人民币|¥)\s*{_AMOUNT}|(?<!\d){_AMOUNT}\s*(?:亿元?|万元?|千元|元|块钱?|人民币|个百分点|%)|'
    rf'(?:超过?|高于|低于|不到|大于|小于|至少|至多|不少于|不满|[≥≤<>]=?)\s*{_AMOUNT}(?![\d./年月日-])')
_YEAR_MONTH = re.compile(
    rf'(?<!{_NUM})(?:(?P<year>{_YEAR}{{2}}|{_YEAR}{{4}})年|(?P<relative>去年|上年|前年|今年|本年))'
    rf'的?(?P<month>{_MONTH})月(?:份)?')
_DELIMITED = re.compile(r'(?<!\d)(\d{4})[./-](\d{1,2})(?!\d)(?:月份?)?')
_COMPACT = re.compile(r'(?<!\d)(\d{4})(\d{2})(?!\d)(?:月份?)?')
_ONLY_MONTH = re.compile(rf'(?<!{_NUM})({_MONTH})月(?:份)?')
_RANGE = re.compile(rf'(?<!{_NUM}){_NUM}{{1,2}}月?(?:至|到|和|与|及|、|,|~|-|/){_NUM}{{1,2}}月')
_DAY = re.compile(
    rf'(?<!\d)\d{{4}}[./-]\d{{1,2}}[./-]\d{{1,2}}|(?<!\d)\d{{8}}(?!\d)|'
    rf'{_NUM}+月{_NUM}{{1,3}}(?:日|号)|{_NUM}+日(?:的|份|之前|以后)?(?:预算|回款|收入|费用|订货)|'
    rf'(?:过去|最近|近){_NUM}+(?:周|星期|日|天)|'
    r'上旬|中旬|下旬|本周|上周|上星期|这星期|昨天|昨日|前天|明天|'
    r'(?:今天|今日)(?!看什么|需要|关注|推荐|重点|.{0,10}(?:关注|留意|优先看|预警))')
_UNSUPPORTED = re.compile(
    r'季度|上半年|下半年|[一二三四1234]季|q[1-4]|上季|下季|全年|年度(?!累计)|近年|明年|去年底|农历|正月|腊月')
_WINDOW = re.compile(r'(?:最近|近|过去|此前|前|连续)(?:[3三6六]|两|2)个?月(?!前)')
_MULTI = '请一次选择一个会计月。环比、同比和连续月份的分析会按问题口径计算。'
_SPLIT = '请把不同月份的金额分开提问。要看变化，可指定一个月并说明环比或同比。'
_ANNUAL = '请指定具体会计月，如 2026年11月。年内累计可查预算和 KPI。'
_FUTURE = '未来经营数据尚未发生。可以查询所选月末后30天内到期的项目或应收。'
_CURRENT = r'本月|本期|当月|当期|这个月|这月|这期|当前月'
_BASELINE = r'对比|比较|环比|比起?|较之?|相较于|相对于?|和|与|跟|同|对照'
_RELATIVE = re.compile(rf'上上?[月期]|{_CURRENT}|(?:去年|上年|前年)(?:同期|同月)|{_MONTH}个月前|最新')
_MONTH_REFERENCE = re.compile(rf'§|{_RELATIVE.pattern}')
_CHANGE = re.compile(r'增长|增加|减少|下降|上升|变化|增减|涨|跌|[高低多少]了?多少|差额|差了?多少')
_LATEST_FOLLOWUP = re.compile(r'(?:那|那么|换成|改成|换到|切到|改到|再看)?(?:本月|本期|这个月|这月|这期)(?:的?呢|吧)?[?。!]*')


def _check_month_roles(text, explicit):
    """区分一个目标月加比较基期，与两次金额请求。此处 § 代表已经提取的年月。"""
    text = re.sub(_CURRENT, '本月', text).replace('上期', '上月')
    if explicit and re.search(
            r'(?:比起?|较之?|相较于|相对于?|对照|跟|和|与)§|§(?:相比|对比|比较)(?!上月|去年|上年)', text):
        raise ValueError(_SPLIT)
    periods = set(_RELATIVE.findall(text))
    if len(periods) + bool(explicit) < 2:
        return
    # 双期业务条件本身就是一道题，例如从上月已达标转成本月未达标。
    if re.search(r'上月.{0,16}(?:达标.{0,10}转为|差旅.{0,12}订货|逾期.{0,10}(?:转为|收回)|毛利率测算)', text):
        return
    # 同一组指标按同一个基期比较可以一起答。两个时期各有不同的指标时，不能按环比逐列计算。
    groups = {frozenset(_amount_fields(part)) for part in _MONTH_REFERENCE.split(text)}
    groups.discard(frozenset())
    if len(groups) > 1:
        raise ValueError(_SPLIT)
    multiple_changes = (groups and len(next(iter(groups))) > 1 and _CHANGE.search(text)
                        and re.search(r'环比|同比|[比较]上月|[比较](?:去年|上年)同期|上月相比|同期相比', text))
    if (len(re.findall(r'多少|几家|几笔|几成|总计', text)) > 1 or
            re.search(r'分别|各自|各是|各有|各多少', text) and not multiple_changes):
        raise ValueError(_SPLIT)
    # “十月与上月相比”“上月比去年同期”均以第一个月份为截止月。
    if re.search(r'同比|环比|对比|比较|相比|较|比(?:上月|上期|去年|上年|前年|本月|本期|起来|一下)|'
                 r'(?:上月|本月|同期|同月)比(?!例|率|重)', text):
        if not explicit or not re.search(_CURRENT, text):
            return
    raise ValueError(_SPLIT)


def _spoken_year(match):
    # “二千零二十五年”与逐字读的“二〇二五年”指向同一个四位年份。
    return ''.join((part or '0').translate(_TRANS) for part in match.groups()) + '年'


def _month_number(raw):
    digits = raw.translate(_TRANS)
    if digits == '十':
        return 10
    if re.fullmatch('十[12]', digits):
        return 10 + int(digits[-1])
    if digits.isdigit() and len(digits) <= 2 and (raw.isdigit() or len(raw) == 1 or digits.startswith('0')):
        n = int(digits)
        if 1 <= n <= 12:
            return n
    raise ValueError('月份无效，请提供 1 到 12 月中的一个月份。')


def _year_number(raw, periods):
    year = raw.translate(_TRANS)
    if len(year) == 4:
        return int(year)
    matches = {p[:4] for p in periods if p[2:4] == year}
    if len(matches) != 1:
        raise ValueError('年份不明确或超出数据范围，请使用四位年份和月份。')
    return int(matches.pop())


def _relative_month(text, base, latest):
    # 比较基期不应当被当成新的截止月，例如“与上月相比”仍以当前选择为准。
    current = re.search(_CURRENT, text)
    recent = re.search(r'最新|(?:回到|改回|换回|切换到|看)(?:本月|本期|这个月)', text)
    # “上月呢 → 这个月呢”恢复最新会计月。历史页里的“本月收入比上月”仍按当前选择。
    if recent or _LATEST_FOLLOWUP.fullmatch(text):
        return latest
    past = re.search(rf'({_MONTH})个月前', text)
    if past:
        return _shift(base, -_month_number(past[1]))
    if re.search(r'上上个?月|上上期', text):
        return _shift(base, -2)
    last = r'上月|上期'
    if re.search(last, text) and not current and not re.search(
            rf'(?:{_BASELINE})(?:{last})|(?:{last})(?:相比|对比|比较|以来|比(?:呢|如何|怎么样|\?|$))', text):
        return _shift(base, -1)
    years = re.search(r'(前年|上年|去年)(?:同期|同月)', text)
    if years and not current and not re.search(
            rf'同比|相比|对比|比较|同期以来|(?:同期|同月)比(?!率|例|重)|(?:{_BASELINE})(?:去年|上年|前年)', text):
        return _shift(base, -24 if years[1] == '前年' else -12)
    return base


def period(text, meta, base):
    """解析单一会计月。只按台账月份寻址，缺月不跳至最近的可用月。"""
    text = _compact(_THRESHOLD.sub('金额', unicodedata.normalize('NFKC', text))).replace('个月之前', '个月前')
    text = re.sub(r'(去年|上年|前年)的?(?:同期|同月|同一个月|这个月|这一月)', r'\1同期', text)
    text = re.sub(r'最近一期|最[近新]一个月', '最新', text)
    text = re.sub(r'上(?:一个?|个)?(?:会计|自然)?([月期])|前一个?([月期])',
                  lambda m: '上' + (m[1] or m[2]), text)
    text = re.sub(r'([一二两三四五六七八九])千(?:([一二三四五六七八九])百)?'
                  r'(?:零?([一二三四五六七八九])十)?(?:零?([一二三四五六七八九]))?年', _spoken_year, text)
    text = text.replace('元月', '1月')
    periods = meta.get('periods') or []
    if not periods:
        raise ValueError('请先接入至少一个会计月的经营数据。')
    latest = meta.get('latest') or max(periods)
    base = base or latest
    if _DAY.search(text):
        raise ValueError('当前经营台账只支持月度口径，请指定会计月，不支持按日或按周查询。')
    if _RANGE.search(text) or re.search(r'上上?月(?:和|至|到|与|、)(?:本月|上月|当月)(?!相比|对比|比较|比)', text):
        raise ValueError(_MULTI)
    if _UNSUPPORTED.search(text):
        raise ValueError(_ANNUAL)
    if re.search('下(?:一个?|个)?月|下期|未来|下周', text):
        if not re.search('到期|回款提醒', text) or re.search(r'未来(?!30天|三十天)', text):
            raise ValueError(_FUTURE)
    # 问题库的期间窗口由计算引擎处理。避免把“近三月”识别为三月份。
    for phrase in _WINDOW.findall(text):
        # 业务窗口与相对月份分开解析，超出问题库的任意区间不得退回单月。
        if '六' in phrase or '6' in phrase:
            if not re.search(r'[订定]收回|收入|回款|订货|订单', text) or re.search('合计|累计|总共|总额|一共', text):
                raise ValueError(_MULTI)
        if '三' in phrase or '3' in phrase:
            trend = re.search(r'(?:最近|近|过去)[三3]个?月', text)
            if phrase.startswith(('前', '此前')) and not trend and not re.search('均值|费用异常|费用突增', text):
                raise ValueError(_MULTI)
            # 可加总的月度经营发生额。应收和固定码是月末存量，不跨月相加。
            if trend and re.fullmatch(r'(?:换成|改成|改为|只看|看看|再看|切换到|那)?(?:最近|近|过去)[三3]个?月(?:的?呢)?[?。]?', text):
                continue
            amounts = (trend and re.search(r'营收|(?<!应)收款|实收|定货|新签额|毛利|预算|费用|差旅|出差|开支|支出', text)
                       and re.search('多少|金额|合计|总计|总和|总额|总共|数额|规模|达成率|完成率|执行率|'
                                     '毛利率|费用率|(?:差旅|出差)(?:费用|费|支出)?的?(?:占比|占费用|比重)', text))
            if not amounts and not re.search(r'[订定]收回|收入|回款|订货|订单|超支|超预算|均值|平均|突增|费用异常', text):
                raise ValueError(_MULTI)
        if ('两' in phrase or '2' in phrase) and not re.search(r'前[两2]个月.*(?:缺口|订货)|订货.*前[两2]个月', text):
            raise ValueError(_MULTI)
    text = _WINDOW.sub('窗口', text)
    text = re.sub(r'年初至今|(?:今年|本年|年内|年度)累计|本年迄今|今年以来', '累计', text)
    if re.search(rf'(?:近|过去|连续|前){_NUM}+个?月(?!前)', text):
        raise ValueError(_MULTI)
    explicit = []

    def save(year, month):
        explicit.append(f'{year:04d}{_month_number(month):02d}')
        return '§'

    def explicit_year(match):
        year = (_year_number(match['year'], periods) if match['year'] else
                int(base[:4]) - {'前年': 2, '上年': 1, '去年': 1, '本年': 0, '今年': 0}[match['relative']])
        return save(year, match['month'])

    text = _YEAR_MONTH.sub(explicit_year, text)
    text = _DELIMITED.sub(lambda m: save(int(m[1]), m[2]), text)
    text = _COMPACT.sub(lambda m: save(int(m[1]), m[2]), text)
    text = _ONLY_MONTH.sub(lambda m: save(int(base[:4]), m[1]), text)
    if re.search(r'§[0-9]{1,2}(?![0-9天日])', text):
        raise ValueError('当前经营台账只支持按会计月查询，请核对日期。')
    if len(explicit) > 1 or re.search(
            r'§(?:至|到|~|-|、)(?:[0-9一二三四五六七八九十]|上月|本月|当月|今年|去年|现在|目前|今)'
            r'|§(?:起|以来|之后|以前|之前)|(?:上月|上期)(?:到|至)(?:今|现在|目前)', text):
        raise ValueError(_MULTI)
    if re.search(r'§(?:和|与|及|、)(?:上月|本月|当月|上期)(?!相比|对比|比较|比)', text):
        raise ValueError(_MULTI)
    if (re.search(r'(?:§|本月|本期|上月|上期|当月)(?:和|与|及|、)(?:去年|上年|前年)(?:同期|同月)', text)
            and not re.search(r'同比|对比|比较|相比|差距|差额|差多少|变化|增|降', text)):
        raise ValueError(_MULTI)
    _check_month_roles(text, explicit)
    if re.search(rf'{_NUM}+年|(?:上年|去年|前年|本年|今年)(?!同期|同月)|(?<!\d)(?:19|20)\d{{2}}(?![万亿元笔个天%])|'
                 rf'(?<!\d)\d{{5,}}(?!\d)|近半年|过去半年|(?:近|连续|过去|前){_NUM}+(?:个?月|期|年)(?!前)', text):
        raise ValueError(_ANNUAL)
    if explicit:
        target = explicit[0]
    else:
        target = _relative_month(text, base, latest)
    if target not in periods:
        raise ValueError(f'当前经营版本没有 {target} 的记录，未用其他月份替代。')
    return target


# 优先用导入名称。只有用户省略了“代表处”等后缀，才需要常见地域词防止静默退回整体。
_REGIONS = re.compile(
    '东北|华北|华中|华南|华东|西北|西南|京津冀|长三角|珠三角|北京|天津|上海|重庆|香港|澳门|台湾|'
    '广州|深圳|杭州|南京|武汉|成都|长沙|昆明|西安|苏州|宁波|厦门|青岛|大连|无锡|佛山|东莞|'
    '沈阳|合肥|郑州|南昌|福州|济南|石家庄|长春|哈尔滨|海口|珠海|扬州')
_SUFFIX = r'代表处|办事处|分公司'
_ALL = re.compile(
    rf'(?:按|各个?|各家|各个不同|每[一家个]|所有|全部|不限|不分|哪(?:些|个|家|几[家个])|几[家个]|多少[家个]?|不同)(?:的)?(?:{_SUFFIX}|区域|地区)'
    rf'|哪(?:些|个|家|几[家个])(?:超预算|未达标|超支|落后|达标|逾期)(?:的)?(?:{_SUFFIX}|区域|地区)'
    rf'|(?:最高|最低|最多|最少|最差|最好|最慢|最快|最弱)(?:的)?(?:{_SUFFIX}|区域|地区)'
    rf'|(?:{_SUFFIX}|区域|地区)(?:分别|排名|排行|对比)'
    r'|(?:哪里|哪儿|哪些地方|哪个地方)(?:的)?(?:预算|回款|收入|费用|订货|订收回|超支|应收|逾期|投入|产出|目标|项目)'
    r'|(?:回到|改回|切到|切换到|看)(?:整体|全部)|全公司|整个公司|公司(?:整体|总体|合计)|全体(?:的|代表处)|'
    r'所有区域|全量|全国|取消筛选|清空筛选|全部地区|各地|各区|^全部$')
_GENERIC = re.compile(rf'(?:{_SUFFIX}|区域|地区)')
_PREFIX = re.compile(
    r'^(?:请问|请|麻烦|能否|帮我|看看|查查|看下|看一下|查一下|一下|查询|查看|对比|切换到|切到|切换|改成|改到|'
    r'换到|换成|只看|改看|改回|回到|再看|再查|想看|我想知道|我想|我希望|给我|查|看|问|的|§|[,:、]|帮忙|告诉我|了解|想知道|'
    r'展示|显示|统计|打开|下钻|复盘|提供|按照|找出|算算|找找|报下|报一下|列出|汇总|到目前为止|'
    r'[0-9零〇一二三四五六七八九十./-]+[年月]|[上本当下这]个?[月期]|去年|前年|今年|最新)+')
_INDICATOR = re.compile(
    r'(?:可用)?预算|(?:营业)?收入|营收|费用|支出|差旅|出差|回款|收款|逾期|欠款|应收|[订定]货|订单|[定订]收回|投入|产出|毛利|项目|固定码|kpi|roi|'
    r'经营|目标|超支|风险|达标|异常|单据|发票|票据|编号|开票|账龄|代表处|办事处|分公司|地区|区域')
_GENERAL = re.compile(
    r'[年月季期天周这那我你本已请能该哪几谁]|[0-9一二三四五六七八九十]|当前|全部|全国|整体|总体|所有|是否|多少|如何|为什么|'
    r'手里|手上|账上|账面|最近|连续|近来|各|每|公司|业务|考核|客户|销售|实际|真实|重点|现金|交付|验收|超额|缺口|完成|新增|'
    r'累计|合计|以来|至今|对比|比较|同期|同比|环比|跟进|排名|偏低|下降|下滑|增长|增加|减少|主要|影响|即使|假设|如果|阶段|'
    r'优先|分析|明细|情况|超过|变化|大额|进度|建议|查|看|先|关注|有|未|达成|指标|金额|还差|不足|低于|高于|'
    r'现在|目前|关于|即将|剩余|累积|刚才|总共|单个|单独|名下|对于|非常|管理|价格|提前|含税|具体|图表|展示|执行|最近|'
    r'拖欠|超期|滞后|延迟|延误|紧急|资金|办公|推进|停滞|拖期|催收|垫付|严重|重大|关键|对应|有关|可用|剩下|最新|'
    r'可支配|计划|预计|预估|最后|原定|财务|综合|总计|平均|最高|最低|扣除|直接|尤其|特别是|其中|然后|另外|以及')
_UNCERTAIN = '请一次选择一个代表处或查看全部代表处，暂不支持多选和排除指定地区。'


@lru_cache(maxsize=4)
def _aliases(names):
    # 最长匹配解决“华北”和“华北一区”。同一个简称若映射多家，必须说出全称。
    aliases = {}
    for name in names:
        full = _compact(name)
        stem = re.sub(rf'(?:{_SUFFIX})$', '', full)
        for alias in {full, stem}:
            if alias and (alias == full or len(alias) >= 2):
                aliases.setdefault(alias, set()).add(name)
    return aliases, max(map(len, aliases), default=0)


def _latin(char):
    return char.isascii() and char.isalnum()


def _extract(text, names):
    aliases, limit = _aliases(tuple(names))
    found, remaining = set(), []
    pos = 0
    while pos < len(text):
        for end in range(min(pos + limit, len(text)), pos, -1):
            word = text[pos:end]
            if word not in aliases:
                continue
            if ((pos and _latin(text[pos - 1]) and _latin(word[0])) or
                    (end < len(text) and _latin(text[end]) and _latin(word[-1]))):
                continue
            choices = aliases[word]
            if len(choices) > 1:
                raise ValueError('这个简称对应多个代表处，请指定全称。可选 ' + '、'.join(sorted(choices)[:5]))
            found.update(choices)
            remaining.append('§')
            pos = end
            break
        else:
            remaining.append(text[pos])
            pos += 1
    return ''.join(remaining), found


def _unknown(names, closest=()):
    choices = sorted(closest) or list(names[:6])
    raise ValueError('未识别这个代表处，请在筛选器中核对全称。' + ('可选 ' + '、'.join(choices) if choices else ''))


def _unmatched_prefix(text):
    """“查一下珠海的预算”这类短语省略了机构后缀。只检查明确的短名称位置。"""
    rest = _PREFIX.sub('', text)
    metric = _INDICATOR.search(rest)
    if not metric:
        return False
    candidate = rest[:metric.start()].rstrip('的')
    return (bool(re.fullmatch('[一-鿿]{2,4}', candidate)) and not _GENERAL.search(candidate)
            and candidate not in ('相关', '其他', '其余', '部分', '低效', '所选', '不同', '怎么'))


def office(text, names, current):
    """只返回名称清单中的唯一代表处或整体。显式错名、排除、多选均不能静默回退。"""
    text, found = _extract(_compact(text), names)
    if re.search(r'总部|总公司|(?:按(?:照)?|分|各|每个|哪些|哪个|不同)(?:城市|省份|省市|省区|区县|大区|事业部|部门|团队)', text):
        raise ValueError('目前组织范围按代表处统计，请在筛选器中选择代表处。')
    if len(found) > 1 or re.search(
            r'(?:除(?:了)?|排除|不[看查含]|去掉|不包括|剔除|不要看?)(?:的)?§|§(?:外|以[北南东西])|'
            r'(?:以外|之外|除外).{0,8}(?:代表处|办事处|分公司|区域|地区)|'
            r'除(?:了)?.{1,10}(?:以外|之外|外的)|§(?:以外|之外|除外)|'
            r'§(?:和|跟|与|对比|以及|、)(?:其他|其余|别的|另外)(?:代表处|地区|区域)', text):
        raise ValueError(_UNCERTAIN)
    if _REGIONS.search(text):
        _unknown(names)
    if re.search(rf'§(?:市|省)?(?:{_SUFFIX})|§[东西南北一二三四五六七八九十0-9]+(?:区|部|组)|§[一-鿿]{{1,5}}(?:片区|分区)', text):
        _unknown(names, found)
    parts = re.split(r'§(?:和|与|及|跟|、|,|vs|对比|比较)|(?:和|与|及|跟|、|,|vs)§', text)
    if found and len(parts) > 1:
        for part in parts:
            part = _PREFIX.sub('', part)
            part = re.sub(r'分别|相比|对比|比较|两[地家个]|(?:的)?(?:数据|情况)$', '', part)
            if (re.fullmatch('[一-鿿]{2,6}', part) and not _GENERAL.search(part)
                    and not _INDICATOR.search(part)) or _unmatched_prefix(part):
                raise ValueError(_UNCERTAIN)
    if _ALL.search(text):
        if found:
            raise ValueError(_UNCERTAIN)
        return ''
    if _unmatched_prefix(text) or any(_unmatched_prefix(part) for part in re.split('[,。;!?]', text)[1:]):
        _unknown(names, found)
    # “回款多少，只看某地”时不能被前半句已识别的回款指标掩盖。
    change = re.search(r'(?:只看|换成|换到|切换到|改到|改成)([一-鿿]{2,6}?)(?:的|呢|吧)?[?。!]*$', text)
    if change and not _INDICATOR.search(change[1]) and not _GENERAL.search(change[1]):
        _unknown(names, found)
    # 已知“地区”类后缀只允许明确的泛指或紧接已选名称，其他情况按未知全称处理。
    for m in _GENERIC.finditer(text):
        before = text[:m.start()]
        if before and not re.search(
                r'§[市省]?$|(?:怎么看|比较|对比|查看|看看|查询|看下|一下|这个|所有|按|各|哪|哪些|多少|哪些家|'
                r'各家|本月|上月|上期|本期|当月|\d月|的|家|有关|部分|重点|相关|其他|其余|低效|一个|本|该|当前|所选|同一|'
                r'超预算|未达标|落后|达标|超支|延期|逾期)$',
                before):
            _unknown(names, found)
    if found:
        return next(iter(found))
    if re.search(r'切换到|改成|换成|改到|只看|换到|改回', text) and not _INDICATOR.search(text) and not re.search(
            rf'[上本当这]个?[月期]|单月|最新|整体|年|\d{{6}}|{_NUM}+(?:个?月|天|万|元|亿|成|%)', text):
        _unknown(names)
    if current and current not in names:
        _unknown(names)
    return current or ''

"""Check preference routing and next-day ranking with isolated browser identities.

    XBOSS_BROWSER=/usr/bin/google-chrome python -B qa/check_learning.py

The temporary demo server disables model calls. Only its accounting clock is advanced.
All votes, review decisions, event batches and scores go through the HTTP interface.
"""
from collections import Counter
from datetime import datetime, timedelta, timezone
import math
import os
import time
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

from harness import demo_server


class DemoTime(datetime):
    offset = 0

    @classmethod
    def now(cls, tz=None):
        noon = datetime(2026, 12, 18, 12, tzinfo=timezone(timedelta(hours=8)))
        return (noon + timedelta(days=cls.offset)).astimezone(tz)


def get(page, route, **params):
    response = page.request.get('/api/' + route, params=params)
    assert response.ok, response.text()
    return response.json()


def post_action(page, route, action):
    with page.expect_response('**/api/' + route) as result:
        action()
    response = result.value
    assert response.ok, response.text()
    return response.json()


def profile(browser, url, errors):
    page = browser.new_page(base_url=url, viewport=dict(width=1440, height=900), reduced_motion='reduce')
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('response', lambda r: errors.append(f'{r.status} {r.url}') if r.status >= 400 else None)
    page.set_default_timeout(9000)
    page.add_init_script("""localStorage.setItem('xf-launchpad', JSON.stringify({pace:'quiet',scene:'forest'}))""")
    return page


def home(page):
    page.goto('/?mode=sales')
    expect(page.locator('.suggestion')).to_have_count(3)
    uid = page.evaluate("localStorage.getItem('xf-uid')")
    assert uid
    return uid


def open_question(page, index):
    data = post_action(page, 'drill/explain', page.locator('.suggestion').nth(index).click)
    expect(page.locator('.ai-ans')).to_have_count(2)
    return data


def close_question(page):
    page.locator('.drill-tools [data-a=close]').click()
    expect(page.locator('dialog.drill')).to_be_hidden()


def choose(page, pick, custom=''):
    if pick == 'c':
        page.locator('[data-a=custom]').click()
        page.locator('.ai-custom textarea').fill(custom)
        button = page.locator('.ai-custom [type=submit]')
    else:
        button = page.locator(f'[data-a=choose][data-k={pick}]')
    vote = post_action(page, 'analysis/choose', button.click)
    expect(page.locator('.ai-actions')).to_be_hidden()
    assert vote['eligible'] == (pick in ('a', 'b')), vote
    return vote


def follow(page, text):
    field = page.locator('.ai-follow input')
    field.fill(text)
    return post_action(page, 'analysis/follow', lambda: field.press('Enter'))


def counts(page, total, valid, pairs, pending=0, neither=0):
    stats = get(page, 'analysis/stats')
    expected = dict(total=total, valid=valid, ready=valid, pairs=pairs, pending=pending, neither=neither)
    assert all(stats[k] == v for k, v in expected.items()), (stats, expected)


def feedback(a, b, editor):
    left, right = home(a), home(b)
    assert left != right
    first, second = open_question(a, 0), open_question(b, 0)
    assert first['answers'] == second['answers']
    angle_a, angle_b = [answer['angle'] for answer in first['answers']]
    assert {angle_a, angle_b} == {'growth', 'risk'}

    # Using another browser's analysis ID must neither record a vote nor set a preference.
    for route, body in [('choose', dict(choice='a')), ('follow', dict(text='以后先看风险'))]:
        res = b.request.post('/api/analysis/' + route, data=dict(uid=right, id=first['id'], **body))
        assert res.status == 400 and '未找到这次分析' in res.json()['error'], res.text()
    counts(a, 0, 0, 0)
    assert get(b, 'analysis/preference', uid=right)['source'] == 'default'

    choose(a, 'a')
    choose(b, 'b')
    close_question(a)
    close_question(b)
    assert open_question(a, 1)['answers'][0]['angle'] == angle_a
    own = open_question(b, 1)
    assert own['answers'][0]['angle'] == angle_b
    choose(a, 'none')
    expect(a.locator('.ai-done')).to_contain_text('不参与偏好训练')
    counts(a, 3, 2, 2, neither=1)
    assert get(a, 'analysis/preference', uid=left)['angle'] == angle_a

    label = {'growth': '增长', 'risk': '风险'}[angle_b]
    follow(a, '以后先看' + label)
    assert get(a, 'analysis/preference', uid=left)['source'] == 'explicit'
    close_question(a)
    assert open_question(a, 2)['answers'][0]['angle'] == angle_b
    follow(a, '恢复默认偏好')
    pref = get(a, 'analysis/preference', uid=left)
    assert (pref['source'], pref['angle']) == ('history', angle_a)
    close_question(a)
    print('PASS independent A/B choices, cross-user checks, neither and explicit preferences')

    good = '建议先核对这几类客户的采购节奏，再跟进大额订单的交付进度。'
    bad = '本期报告金额为 478242.81 亿元[F1]，值得特别关注。'
    assert choose(b, 'c', good)['custom']['status'] == 'pending'
    close_question(b)
    wrong = open_question(b, 2)
    assert '找不到' in choose(b, 'c', bad)['custom']['note']
    counts(b, 5, 2, 2, pending=2, neither=1)

    editor.goto('/review.html')
    expect(editor.locator('.rv-item')).to_have_count(2)
    for data, text, status, remaining in [(own, good, 'verified', 1), (wrong, bad, 'rejected', 0)]:
        row = editor.locator(f'.rv-item[data-id="{data["id"]}"]')
        expect(row.locator('.rv-text')).to_have_text(text)
        row.locator('summary').click()
        for index, answer in enumerate(data['answers']):
            expect(row.locator('.rv-choice').nth(index)).to_contain_text(answer['text'])
        decision = post_action(editor, 'analysis/review', row.locator(f'[data-v={status}]').click)
        assert decision['eligible'] == (status == 'verified'), decision
        expect(editor.locator('.rv-item')).to_have_count(remaining)
        counts(editor, 5, 3, 4, pending=remaining, neither=1)
    for status, expected_text in [('verified', good), ('rejected', bad)]:
        editor.locator(f'#tabs [data-s={status}]').click()
        expect(editor.locator('.rv-text')).to_have_text(expected_text)
    assert get(b, 'analysis/preference', uid=right)['angle'] == angle_b
    print('PASS C review snapshots, approval and rejection · 5 responses, 3 votes, 4 pairs')


def expected_score(question, events):
    """Compute the first day's score from browser events, without calling the ranker."""
    def interest(axis, key):
        views, intent = 0, 0
        for event in events:
            if event.get(axis) != key:
                continue
            kind = event['kind']
            if kind == 'exposure':
                views += 1
            elif kind == 'dwell':
                if event['dwell_ms'] >= 1000:
                    intent += min(1.5, event['dwell_ms'] / 30000)
            else:
                intent += {'click': 1, 'ask': 1.5, 'drill': 2}[kind]
        return math.tanh((intent - views * .25) / (4 + views))

    gain = .9 * interest('item', question['id']) + .65 * interest('dim', question['dim'])
    return round((question['score'] + .08) * math.exp(max(-.9, min(1.1, gain))), 8)


def ranking(page):
    # Chromium does not expose the body of a Blob beacon in request.post_data.
    # Observe a copy of each payload and let the native browser send it unchanged.
    page.add_init_script("""(() => {
      const send = navigator.sendBeacon.bind(navigator);
      window.batches = [];
      navigator.sendBeacon = (path, body) => {
        if (path === '/api/events') body.text().then(text => batches.push(JSON.parse(text)));
        return send(path, body);
      };
    })()""")
    finished = []
    page.on('requestfinished', lambda req: finished.append(req) if req.url.endswith('/api/events') else None)
    uid = home(page)
    baseline = get(page, 'questions', uid='unseen')
    before = baseline['questions']
    assert baseline['day'] == '2026-12-18' and len(before) == 9
    target = before[-1]
    for _ in range(2):
        page.locator('#shuffle').click()
    expect(page.locator('.suggestion').last).to_contain_text(target['text'])
    for visit in range(4):
        open_question(page, 2)
        if visit == 0:
            result = follow(page, '再看看哪些客户采购减少了')
            assert result['subject']['filters'] == target['subject']['filters'], result
            expect(page.locator('.drill select[name=group]')).to_have_value('customer_name')
            expect(page.locator('.ai-ans')).to_have_count(2)
        elif visit == 1:
            post_action(page, 'drill/explain', page.locator('.dc-row').first.click)
            expect(page.locator('.ai-ans')).to_have_count(2)
        close_question(page)

    # Wait for the real debounced delivery, including dwell on the final close,
    # before advancing the server clock. A sleep alone can race a busy browser.
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        batches = page.evaluate('window.batches')
        events = [e for batch in batches for e in batch['items']]
        kinds = Counter(e['kind'] for e in events)
        if kinds['dwell'] == 6 and len(finished) == len(batches):
            break
        page.wait_for_timeout(50)
    else:
        raise AssertionError((kinds, len(finished), len(batches)))
    assert all(batch['uid'] == uid for batch in batches)
    assert kinds == Counter(exposure=9, click=4, ask=1, drill=1, dwell=6), kinds
    assert get(page, 'questions', uid=uid)['questions'] == before

    DemoTime.offset = 1
    after = get(page, 'questions', uid=uid)
    assert after['day'] == '2026-12-19' and after['personalized']
    assert get(page, 'questions', uid='unseen')['questions'] == before
    expected = sorted(((q['id'], expected_score(q, events)) for q in before), key=lambda pair: -pair[1])
    actual = [(q['id'], q['rank_score']) for q in after['questions']]
    assert expected == actual and actual[0][0] == target['id'], (expected, actual)
    page.reload()
    expect(page.locator('.suggestion span')).to_have_text([q['text'] for q in after['questions'][:3]])
    print('PASS next day · all nine scores matched, last question moved to first, unseen reader unchanged')


def main():
    with demo_server() as url, sync_playwright() as pw:
        # Import only after demo_server has isolated the model, dataset and feedback DB.
        from app import flow, learning
        DemoTime.offset = 0
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        errors = []
        try:
            with patch.object(flow, 'datetime', DemoTime), patch.object(learning, 'datetime', DemoTime):
                feedback(*(profile(browser, url, errors) for _ in range(3)))
                ranking(profile(browser, url, errors))
        finally:
            browser.close()
        assert not errors, errors


if __name__ == '__main__':
    main()

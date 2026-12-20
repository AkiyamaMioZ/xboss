"""Verify all specialist topics against a real, loopback-only model on simulated inputs."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from time import monotonic, sleep
from urllib.parse import urlencode
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

from harness import demo_server


def main():
    with demo_server(live_model=True) as base, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        try:
            page = browser.new_page(base_url=base, viewport={'width': 1380, 'height': 930})
            page.goto('/insights.html?mode=hr&id=hr_plan')
            uid = page.evaluate('XF.uid()')

            def get(path, **kwargs):
                url = base + '/api/ops/' + path + '?' + urlencode(dict(uid=uid, **kwargs))
                with urlopen(url, timeout=30) as response:
                    return json.load(response)

            def generate(pair):
                topic, question = pair
                params = dict(id=question['id'], domain=topic['domain'], revision=topic['revision'])
                start = monotonic()
                while monotonic() - start < 95:
                    result = get('domain/explain', **params)
                    if result['state'] not in ('pending', 'busy'):
                        break
                    sleep(.5)
                paths = result.get('paths', [])
                assert result['state'] in ('ready', 'fallback'), result
                if result['state'] == 'ready':
                    assert 1 <= len(paths) <= 2
                    assert all(x['hypothesis'].endswith('？') and x['verify'].endswith('。') for x in paths)
                else:
                    assert not paths
                print(json.dumps({**params, **result}, ensure_ascii=False), flush=True)
                return question['id'], result

            domains = get('domains')['domains']
            assert {name: len(d['items']) for name, d in domains.items()} == {'hr': 5, 'partner': 8}
            work = [(d, item) for d in domains.values() for item in d['items']]
            with ThreadPoolExecutor(max_workers=2) as pool:
                answers = dict(pool.map(generate, work))
            for group in domains.values():
                selected = next(q for q in group['items'] if answers[q['id']]['state'] == 'ready')
                result = answers[selected['id']]
                first = result['paths'][0]
                page.goto('/' + selected['url'])
                expect(page.locator('#op-interpret')).to_have_attribute('data-status', 'ready')
                expect(page.locator('.analysis-list')).to_contain_text(first['hypothesis'])
                page.locator('#nav-agent').click()
                box = page.locator('.chat-input textarea')
                box.fill('下一步怎么查？')
                with page.expect_response('**/api/chat') as reply:
                    box.press('Enter')
                assert reply.value.json()['ops_context']['id'] == selected['id']
                expect(page.locator('.chat-analysis').last).to_contain_text(first['verify'])
                page.locator('.chat-head [data-a=close]').click()
            after = get('domains')['domains']
            for key, group in domains.items():
                assert after[key]['revision'] == group['revision']
                assert {q['id']: q['summary'] for q in after[key]['items']} == {
                    q['id']: q['summary'] for q in group['items']}
            ready = [r for r in answers.values() if r['state'] == 'ready']
            print('PASS', ready[0]['provider'], len(ready), '/', len(work),
                  '题有核验建议，问题页与追问一致，专题版本和数值未变')
        finally:
            browser.close()


if __name__ == '__main__':
    main()

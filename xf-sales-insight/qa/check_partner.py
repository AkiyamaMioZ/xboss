"""Check both views of the partner ledger and return from a filtered chart point."""
import os
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

from harness import demo_server


def main():
    with demo_server() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        try:
            page = browser.new_page(base_url=url)
            errors = []
            page.on('pageerror', lambda exc: errors.append(str(exc)))
            loc = page.locator
            for width in (1440, 390):
                page.set_viewport_size(dict(width=width, height=844))
                page.goto('/pt-cockpit.html')
                expect(loc('.mini-owner').first).to_be_visible()
                loc('.section-tabs [href*="view=owners"]').click()
                loc('#mini-status').select_option('linked')
                expect(loc('.mini-flag.good').first).to_be_visible()
                loc('#mini-search').fill('不存在的伙伴 XYZ')
                expect(loc('.mini-empty')).to_be_visible()
                loc('.mini-empty button').click()
                expect(loc('#mini-status')).to_have_value('')
                expect(loc('.mini-table tbody tr').first).to_be_visible()
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
                page.goto('/insights.html?mode=partner&id=partner_owners')
                loc('#main-chart .plot-point').first.click()
                expect(loc('.mini-table td').first).to_be_visible()
                assert parse_qs(urlsplit(page.url).query)['sheet'] == ['relation']
                loc('.section-back').click()
                expect(loc('.queue-entry.chosen')).to_have_attribute('data-topic', 'partner_owners')
            assert not errors, errors
        finally:
            browser.close()


if __name__ == '__main__':
    main()

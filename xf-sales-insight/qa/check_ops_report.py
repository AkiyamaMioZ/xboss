"""Verify the standalone monthly brief using an isolated server, Chrome and an offline reader."""
from base64 import b64encode
from copy import deepcopy
import os
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

from harness import demo_server


def get(page, endpoint, **scope):
    response = page.request.get("/api/ops/" + endpoint, params=scope)
    assert response.ok, response.status
    return response.json()


def render(page, feed, question=None, **options):
    args = dict(feed=feed, question=question, **options)
    return page.evaluate("arg => XF.ops.report(arg)", args)


def validate(reader, directory, doc, feed, *, demo=True, sheets=2):
    path = directory / "brief.html"
    path.write_text(doc, encoding="utf-8")
    reader.goto(path.as_uri())
    reader.emulate_media(media="screen")
    loc = reader.locator
    expect(loc(".page")).to_have_count(sheets)
    expect(loc(".demo")).to_have_count(sheets if demo else 0)
    expect(loc("script,iframe,img,link,base,video,object,embed,form,input,meta[http-equiv=refresh]")).to_have_count(0)
    assert reader.evaluate("""() => [...document.querySelectorAll('*')].every(el=>
        [...el.attributes].every(a=>!/^on|^src/i.test(a.name)))""")
    for width in (320, 390, 760, 1440):
        reader.set_viewport_size({"width": width, "height": 880})
        assert reader.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), width
    for url in loc("a").evaluate_all("els=>els.map(e=>e.href)"):
        parts = urlsplit(url)
        assert parts.scheme == "http" and parts.hostname == "127.0.0.1"
        assert parts.path == "/insights.html" and parts.username is None and not parts.fragment
        query = parse_qs(parts.query)
        assert set(query) <= {"period", "revision", "office", "mode", "id", "also"}, query
        assert query["period"] == [feed["period"]]
        assert query["revision"] == [feed["current"]["revision"]]
        if feed["office"]:
            assert query["office"] == [feed["office"]]
    reader.emulate_media(media="print")
    assert reader.evaluate("""[...document.querySelectorAll('.page')].every(p=>
        p.offsetHeight <= 1122 && p.scrollWidth <= p.clientWidth + 1 &&
        p.querySelector('footer').getBoundingClientRect().bottom <= p.getBoundingClientRect().bottom)""")
    # Chromium writes uncompressed page dictionaries. Check the actual printed sheet count too.
    pdf = reader.pdf(prefer_css_page_size=True, print_background=True)
    assert len(re.findall(rb"/Type\s*/Page\b", pdf)) == sheets
    boxes = re.findall(rb"/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)", pdf)
    assert boxes and all(abs(float(w)-595.28)<1 and abs(float(h)-841.89)<1 for w,h in boxes), boxes


def verify_output(page, reader, directory):
    feed = get(page, "feed")
    question = get(page, "detail", id="kpi_rebound")["question"]
    expect(page.locator("#op-reading")).to_contain_text(question["formula"])
    page.locator("#op-report").click()
    with page.expect_download() as pending:
        page.locator('[data-format="html"]').click()
    download = pending.value
    assert download.suggested_filename.endswith(".html")
    doc = download.path().read_text(encoding="utf-8")
    validate(reader, directory, doc, feed)
    expect(reader.locator(".priority")).to_have_count(4)
    expect(reader.locator(".hypotheses")).to_have_count(0)
    expect(reader.locator(".detail")).to_contain_text(question["formula"])
    expect(reader.locator(".detail")).to_contain_text(question["chart"]["points"][0]["display"])
    expect(reader.locator(".detail")).to_contain_text(str(question["evidence_count"]) + " 行依据")
    expect(reader.locator("table")).to_have_count(1)
    for metric in feed["indicators"]:
        for key in ("actual", "target", "achievement", "change"):
            expect(reader.locator("table")).to_contain_text(metric[key])
    detail_url = reader.locator(".detail a").get_attribute("href")
    page.goto(detail_url)
    expect(page.locator("#op-reading")).to_contain_text(question["formula"])
    print("PASS actual amounts, targets, chart, source counts, scoped link and two-sheet A4")

    feed = get(page, "feed", office="北京代表处")
    detail = get(page, "detail", id="budget_ytd", office=feed["office"])["question"]
    first = feed["connections"][0]
    # Synthetic response shape, without a live model or real documents.
    path = {"hypothesis": "是否有跨月确认的支出集中计入本月费用？", "verify": "核对费用审批记录及原始单据日期。"}
    pair = {"key": first["key"], "office": first["office"], "check": "核对费用审批台账与收入确认记录。"}
    opts = dict(briefing={"state": "ready", "pair": pair}, detailAI={"state": "ready", "paths": [path]})
    validate(reader, directory, render(page, feed, detail, **opts), feed)
    expect(reader.locator(".hypotheses")).to_contain_text(path["hypothesis"])
    expect(reader.locator(".hypotheses")).to_contain_text("尚未确认原因")
    expect(reader.locator(".pair")).to_contain_text(pair["check"])
    expect(reader.locator(".trend circle")).to_have_count(len(detail["chart"]["points"]))
    for fact in first["facts"]:
        expect(reader.locator(".pair")).to_contain_text(fact["headline"])
    longer = {k: v * 4 for k, v in path.items()}
    validate(reader, directory, render(page, feed, detail, detailAI={"state": "ready", "paths": [longer]}),
             feed, sheets=3)
    validate(reader, directory, render(page, feed), feed)
    expect(reader.locator(".coverage")).to_be_visible()
    print("PASS single-office brief, monthly trend, separate hypotheses, connections and report without an open question")


def privacy(page, reader, directory):
    feed = get(page, "feed")
    for key in ("ar_customers", "ar_new", "ar_projects", "project_delay", "project_stale"):
        q = get(page, "detail", id=key)["question"]
        doc = render(page, feed, q)
        assert all(item["label"] not in doc for item in q["chart"]["points"]), key
        assert q["chart"]["points"][0]["display"] in doc

    q = get(page, "detail", id="budget_pressure")["question"]
    draft = {"hypothesis": "是否 AI-024 的验收进度影响回款？", "verify": "核对应收单据 AR-123-12 的付款条件。"}
    clean = render(page, feed, q, detailAI={"state": "ready", "paths": [draft]})
    assert 'AI-024' not in clean and 'AR-123-12' not in clean
    assert '该项目' in clean and '该单据' in clean
    secret = "不得被导出的私人内容"
    task = {"note": secret, "user": secret}
    feed.update(uid=secret, tasks=[task])
    feed["current"]["name"] = secret
    for item in feed["questions"] + [q]:
        item.update(note={"title": secret, "quote": secret, "question": secret}, task=task, why=[secret])
    q["table"]["rows"] = [[secret]]
    markup = '</style><script>alert(1)</script><img src="https://invalid.example" onerror="alert(2)">'
    q["title"] = markup
    q["chart"]["points"][0]["label"] = markup
    feed["office"] = '代表处"><svg onload="alert(3)">'
    feed["indicators"][1]["change"] = markup
    doc = render(page, feed, q, detailAI={"state": "pending", "paths": [{"verify": secret, "hypothesis": secret}]})
    assert secret not in doc and markup not in doc
    validate(reader, directory, doc, feed)
    expect(reader.locator(".detail .ask")).to_have_text(markup)
    expect(reader.locator(".detail .bar span").first).to_have_attribute("title", markup)
    print("PASS anonymous customer, invoice and project labels, private fields omitted and HTML rendered as text")


def sparse(page, reader, directory):
    raw = "会计期,代表处,收入,收入目标\n202601,南部,0,5500\n".encode()
    file = {"name": "单月.csv", "base64": b64encode(raw).decode()}
    preview = page.request.post("/api/ops/preview", data={"files": [file]}).json()
    assert preview["ok"], preview["errors"]
    checks = [g['check'] for g in preview['review']['groups'] if g['check']]
    assert page.request.post("/api/ops/commit", data=dict(token=preview['token'], checks=checks, reason='核对稀疏台账')).ok
    feed = get(page, "feed")
    assert not feed["current"]["demo"] and len(feed["indicators"]) == 1
    gap = get(page, "detail", id="budget_pressure")["question"]
    assert not gap["available"]
    validate(reader, directory, render(page, feed, gap), feed, demo=False)
    expect(reader.locator(".detail")).to_contain_text(gap["reason"])
    expect(reader.locator(".overview")).to_contain_text("0.00元")
    expect(reader.locator(".overview")).to_contain_text("0.00%")
    expect(reader.locator(".pair,.hypotheses")).to_have_count(0)
    imported = deepcopy(feed)
    imported["current"].update(demo=True, source="import", revision="example-1234")
    validate(reader, directory, render(page, imported), imported)
    print("PASS imported zero, missing measures, unavailable question and demo workbook marking")


def wide(page, reader, directory):
    prefix = "华东区" + "跨区域联合交付中心" * 16
    rows = ["会计期,代表处,收入,收入目标,预算,费用"]
    for i in range(8):
        office = prefix + str(i) + "代表处"
        rows.append(f"202611,{office},85000000000,0.01,0.02,6000000000")
    file = {"name": "大额.csv", "base64": b64encode("\n".join(rows).encode()).decode()}
    preview = page.request.post("/api/ops/preview", data={"files": [file]}).json()
    assert preview["ok"], preview["errors"]
    checks = [g['check'] for g in preview['review']['groups'] if g['check']]
    assert page.request.post("/api/ops/commit", data=dict(token=preview['token'], checks=checks, reason='核对大额数据')).ok
    for area in ("", office):
        feed = get(page, "feed", office=area)
        q = get(page, "detail", id="budget_pressure", office=area)["question"]
        validate(reader, directory, render(page, feed, q), feed, demo=False)
        expect(reader.locator(".detail")).to_contain_text(q["formula"])
    print("PASS long office labels, full scope links, exceptional ratios and A4 pagination")


if __name__ == "__main__":
    with demo_server() as url, TemporaryDirectory() as directory, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("XBOSS_BROWSER") or None)
        try:
            page = browser.new_page(base_url=url, reduced_motion="reduce")
            reader = browser.new_page(java_script_enabled=False)
            errors, requests = [], []
            page.on("pageerror", lambda error: errors.append(str(error)))
            reader.on("request", lambda request: requests.append(request.url)
                      if not request.url.startswith("file:") else None)
            page.goto("/insights.html?id=kpi_rebound")
            page.wait_for_function("typeof XF.ops.report === 'function'")
            directory = Path(directory)
            verify_output(page, reader, directory)
            privacy(page, reader, directory)
            sparse(page, reader, directory)
            wide(page, reader, directory)
            assert not requests, requests
            assert not errors, errors
        finally:
            browser.close()

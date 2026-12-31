"""Create a runnable ZIP and a cloneable local history from a release tag."""
import argparse
import hashlib
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "outputs"
SCENES = ("road", "lake", "space")
DEMO_FILE = "xf-sales-insight/data/samples/伙伴作战地图-演示.xlsx"
REVIEW_FILE = "xf-sales-insight/resources/review-v5.xlsx"


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


def verify_archive(path, prefix, commit):
    with ZipFile(path) as archive:
        broken = archive.testzip()
        if broken or archive.comment.decode() != commit:
            raise ValueError(f"归档校验未通过 {broken or '提交号不匹配'}")
        names = set(archive.namelist())
        static = "xf-sales-insight/static/"
        required = (
            "run.sh", "xf-sales-insight/run.sh", "xf-sales-insight/app/server.py", DEMO_FILE,
            static + "index.html", static + "css/view.css",
            static + "vendor/echarts.min.js",
            *(static + "js/launchpad/" + name + ".js"
              for name in ("main", "stage", "view", "horizon", "ideas", "soundscape")),
            *(static + "js/launchpad/scene-" + key + ".js" for key in SCENES),
            *(static + "img/scenes/" + key + ".webp" for key in SCENES),
        )
        version = tuple(map(int, re.match(r"xBoss-v(\d+)\.(\d+)", prefix).groups()))
        if version < (5, 1):
            required += (static + 'vendor/three.module.min.js', static + 'vendor/three-LICENSE.txt',
                         *(static + 'js/launchpad/scene-' + key + '.js' for key in ('forest','moon','lantern')),
                         *(static + 'img/scenes/' + key + '.webp' for key in ('forest','moon','lantern')))
        if version >= (5, 0):
            required += (
                *(static + f for f in ('insights.html', 'sources.html', 'css/dispatch.css', 'css/intake.css',
                                       'css/garage.css', 'css/insights.css', 'js/operations.js', 'js/insights.js',
                                       'js/intake.js', 'js/launchpad/dispatch.js', 'js/launchpad/garage.js')),
                *(static + 'js/ops-' + f + '.js' for f in ('chart', 'alerts', 'report', 'records', 'compare')),
                *('xf-sales-insight/app/' + f + '.py' for f in
                  ('operations', 'meetings', 'local_ai', 'ops_ai', 'ops_alerts', 'ops_amounts', 'ops_api',
                   'ops_catalog', 'ops_changes', 'ops_discovery', 'ops_engine', 'ops_io', 'ops_match',
                   'ops_monitor', 'ops_query', 'ops_review', 'ops_scope', 'ops_store')),
                REVIEW_FILE, static + 'js/ops-review.js', static + 'css/ops-review.css',
                *('xf-sales-insight/docs/' + f + '.md' for f in
                  ('经营数据字典', '经营问题与口径', '会议关注点', '个人提醒', '推荐与反馈')),
            )
        if version >= (5, 1):
            if version >= (6, 0):
                pages = ('hr-efficiency', 'hr-data', 'pt-cockpit', 'overview', 'sales', 'detail',
                         'contract', 'analysis', 'customer', 'review', 'module')
                scripts = ('compact-tables', 'hr-data', 'home', 'modules', 'sales', 'poc',
                           'poc-form', 'crm-discovery', 'forecast')
                styles = ('workspace', 'poc', 'sales')
                required += (static + 'sales-contracts-template.csv', 'xf-sales-insight/app/evidence.py')
                retired = ('hr', 'hr-cockpit', 'hr-plan', 'hr-people', 'hr-roster', 'hr-module',
                           'hr-review', 'pt-watch', 'pt-people', 'pt-business', 'pt-map', 'pt-relation')
                if any(prefix + static + p + '.html' in names for p in retired):
                    raise ValueError('归档包含已下线页面')
            else:
                pages = ('hr', 'hr-cockpit', 'hr-plan', 'hr-efficiency', 'hr-people', 'hr-roster',
                         'hr-module', 'hr-review', 'hr-data', 'pt-cockpit', 'pt-watch', 'pt-people',
                         'pt-business', 'pt-map', 'pt-relation')
                scripts = tuple(p for p in pages if p != 'hr') + ('hr-home', 'hr-modules', 'hr-talent', 'pt-common')
                styles = ('pt',)
            required += (
                *('xf-sales-insight/docs/' + name + '.md' for name in
                  ('专题问题与接口', '伙伴经营', '人力数据与口径', '场景生成记录')),
                *(static + page + '.html' for page in pages),
                *(static + 'js/' + name + '.js' for name in
                  (*scripts, 'hr-common', 'hr-ui', 'agent', 'common', 'chat', 'domain-intake', 'domain-reading')),
                *(static + 'css/' + name + '.css' for name in ('app', 'hr', 'scenes', 'horizon', *styles)),
                *(static + 'img/edition/' + name + '.svg' for name in SCENES),
                *('xf-sales-insight/app/' + name + '.py' for name in (
                    'domain_query', 'domain_advice', 'domains', 'hr_api', 'hr_demo', 'hr_io', 'hr_model',
                    'hr_profiles', 'hr_store', 'hr_workbook', 'partner_actions', 'partner_api', 'partner_business',
                    'partner_io', 'partner_model', 'partner_store')),
            )
            for folder, pattern, wanted in (
                ('img/scenes/', '*.webp', {f'{s}.webp' for s in SCENES}),
                ('js/launchpad/', 'scene-*.js', {f'scene-{s}.js' for s in SCENES})
            ):
                found = {Path(f).name for f in names if f.startswith(prefix + static + folder)
                         and Path(f).match(pattern)}
                if found != wanted:
                    raise ValueError(f"场景资产与三景清单不一致 {folder}")
            if any(name.startswith((prefix + 'partner-ops/', prefix + static + 'vendor/three')) for name in names):
                raise ValueError('运行包中发现无关项目或已移除的资源')
        for item in required:
            if prefix + item not in names or not archive.getinfo(prefix + item).file_size:
                raise ValueError(f"必需文件缺失或为空 {item}")
        for name in names:
            relative = name.removeprefix(prefix)
            if not relative or name.endswith("/"):
                continue
            item = Path(relative)
            data = relative.startswith("xf-sales-insight/data/")
            if (not name.startswith(prefix) or ".." in item.parts or
                    (data and relative != DEMO_FILE) or item.name.startswith(".env") or
                    (item.suffix.lower() in {".xls", ".xlsx", ".xlsm", ".xlsb", ".ods", ".tsv"}
                     and relative not in {DEMO_FILE, REVIEW_FILE}) or
                    item.name == "config.local.json" or "__pycache__" in item.parts or
                    (re.search(r"\.(?:csv|db(?:-.*)?|sqlite.*|pyc|pem|key)$", relative, re.I)
                     and not (version >= (6, 0) and relative == static + "sales-contracts-template.csv"))):
                raise ValueError(f"请检查归档中的本机文件 {relative}")


def package(tag):
    if not re.fullmatch(r"v[0-9]+(?:\.[0-9]+){1,2}(?:-[A-Za-z0-9.-]+)?", tag):
        raise ValueError("请指定版本标签，例如 v6.0")
    ref = "refs/tags/" + tag
    commit = git("rev-parse", "--verify", ref + "^{commit}")
    if any(git("rev-parse", branch) != commit for branch in ("HEAD", "refs/heads/main")):
        raise ValueError("ZIP 与完整备份应来自同一发布提交，请切换到本机 main 并使用其顶端的标签")
    name = "xBoss-" + tag
    OUT.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix=".package-", dir=OUT) as temp:
        folder = Path(temp)
        archive, bundle = folder / (name + ".zip"), folder / (name + ".bundle")
        git("archive", "--format=zip", "--prefix=" + name + "/", "-o", str(archive), ref)
        verify_archive(archive, name + "/", commit)
        # Export HEAD too, so a plain git clone checks out main when the machine defaults to master.
        git("bundle", "create", str(bundle), "HEAD", "refs/heads/main", "--tags")
        git("bundle", "verify", str(bundle))
        refs = {key: value for value, key in
                (line.split() for line in git("bundle", "list-heads", str(bundle)).splitlines())}
        if refs.get("HEAD") != commit or refs.get("refs/heads/main") != commit or refs.get(ref) != git("rev-parse", ref):
            raise ValueError("Git 备份缺失版本或主分支")
        files = [archive, bundle]
        for suffix in ("-scenes.jpg", "-tour.mp4", "-座舱实驾.mp4", "-经营驾驶舱.jpg", "-经营简报.html",
                       "-问题分析.jpg", "-人力驾驶舱.jpg", "-伙伴经营.jpg", "-数据接入.jpg",
                       "-演示材料.zip", "-验收记录.md"):
            extra = OUT / (name + suffix)
            if extra.is_file():
                files.append(extra)
        checks = folder / (name + "-SHA256SUMS.txt")
        with checks.open("w", encoding="utf-8", newline="\n") as handle:
            for path in files:
                with path.open("rb") as data:
                    digest = hashlib.file_digest(data, "sha256").hexdigest()
                handle.write(f"{digest}  {path.name}\n")
        for path in (archive, bundle, checks):
            path.replace(OUT / path.name)
            print(OUT / path.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="从本机 main 的发布标签生成运行包、Git 备份与 SHA-256 清单")
    parser.add_argument("tag", help="已创建的版本标签，例如 v6.0")
    package(parser.parse_args().tag)

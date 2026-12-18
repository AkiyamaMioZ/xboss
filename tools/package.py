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
SCENES = ("road", "lantern", "space", "forest", "lake", "moon")
DEMO_FILE = "xf-sales-insight/data/samples/伙伴作战地图-演示.xlsx"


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
            static + "vendor/echarts.min.js", static + "vendor/three.module.min.js",
            *(static + "js/launchpad/" + name + ".js"
              for name in ("main", "stage", "view", "horizon", "ideas", "soundscape")),
            *(static + "js/launchpad/scene-" + key + ".js" for key in SCENES),
            *(static + "img/scenes/" + key + ".webp" for key in SCENES),
        )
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
                    item.name == "config.local.json" or "__pycache__" in item.parts or
                    re.search(r"\.(?:csv|db(?:-.*)?|sqlite.*|pyc|pem|key)$", relative, re.I)):
                raise ValueError(f"请检查归档中的本机文件 {relative}")


def package(tag):
    if not re.fullmatch(r"v[0-9]+(?:\.[0-9]+){1,2}(?:-[A-Za-z0-9.-]+)?", tag):
        raise ValueError("请指定版本标签，例如 v4.0")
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
        for suffix in ("-scenes.jpg", "-tour.mp4"):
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
    parser.add_argument("tag", help="已创建的版本标签，例如 v4.0")
    package(parser.parse_args().tag)

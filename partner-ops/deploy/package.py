"""只从明确的源文件及本次构建结果生成独立发行包，不遍历用户目录。"""
from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo
import argparse
import json
import os
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
ASSETS = ('app.css app.js brief.js domain.js exchange.js fixtures.js icons.js index.html '
          'lucide-LICENSE.txt mark.svg pages.js share.js store.js ui.js').split()
SOURCES = (
    'README.md .gitignore server.py run.sh requirements.txt package.json pnpm-workspace.yaml pnpm-lock.yaml '
    'deploy/install.sh deploy/runtime.sh deploy/pack.mjs deploy/examples.mjs deploy/package.py deploy/check.py '
    'deploy/xboss-partner-demo.service deploy/xboss-partner-local.service '
    'tests/domain.test.mjs tests/test_server.py build/demo.html'
).split() + ['static/'+s for s in ASSETS]
WHEEL='wheels/waitress-3.0.2-py3-none-any.whl'


def archive(path,items):
    with ZipFile(path,'w') as z:
        for name,content in sorted(items.items()):
            desc=ZipInfo(name,(2026,12,20,0,0,0))
            desc.create_system=3
            desc.external_attr=(0o100755 if name.endswith('.sh') else 0o100644)<<16
            z.writestr(desc,content,compress_type=ZIP_DEFLATED,compresslevel=9)
    with ZipFile(path) as z:
        assert z.testzip() is None


def run(*args):
    subprocess.run(args,check=True)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--out',type=Path,default=ROOT.parent/'outputs/partner-ops')
    dest=parser.parse_args().out.resolve()
    dest.mkdir(parents=True,exist_ok=True)
    run('node','deploy/pack.mjs')
    run('node','--test','--test-reporter=spec','tests/domain.test.mjs')
    run(sys.executable,'-B','-m','unittest','discover','-s','tests')
    run('node','deploy/examples.mjs')
    if not Path(WHEEL).is_file():
        run(sys.executable,'-m','pip','download','--no-deps','--only-binary',':all:','--require-hashes',
            '-r','requirements.txt','--dest','wheels','--disable-pip-version-check')
    if sha256(Path(WHEEL).read_bytes()).hexdigest() not in Path('requirements.txt').read_text():
        raise RuntimeError('Waitress 安装包哈希不符合 requirements.txt')
    engine=Path('lib/ops_io.py')
    if not engine.is_file():
        engine=Path('../xf-sales-insight/app/ops_io.py')
    files={'partner-ops/'+name:Path(name).read_bytes() for name in [*SOURCES,WHEEL]}
    files['partner-ops/lib/ops_io.py']=engine.read_bytes()
    examples=ROOT/'build/examples'
    templates={name:(examples/name).read_bytes() for name in json.loads((examples/'list.json').read_text())}
    if len(templates)!=6 or not all(Path(n).name==n and n.endswith('.csv') for n in templates):
        raise ValueError('模板清单无效')
    files.update({'partner-ops/templates/'+n:v for n,v in templates.items()})
    archive(dest/'xBoss-Partner-v1.0.zip',files)
    archive(dest/'xBoss-伙伴运营-导入模板.zip',templates)
    outputs=['xBoss-Partner-v1.0.zip','xBoss-伙伴运营-导入模板.zip']
    for src,leaf in [(Path('build/demo.html'),'离线演示.html'),(examples/'双周简报示例.html','双周简报示例.html'),
                     (examples/'扫码访问.png','扫码访问.png')]:
        name='xBoss-伙伴运营-'+leaf
        (dest/name).write_bytes(src.read_bytes())
        outputs.append(name)
    checksums=''.join(sha256((dest/name).read_bytes()).hexdigest()+'  '+name+'\n' for name in outputs)
    (dest/'SHA256SUMS').write_text(checksums,encoding='utf-8')
    print(checksums)


if __name__=='__main__':
    main()

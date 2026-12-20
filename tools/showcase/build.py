"""Bundle the verified v5.1 demo materials. Run from the source checkout."""
from pathlib import Path
import os
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'outputs'
NAME = 'xBoss-v5.1'
TITLE = NAME + '-演示材料'


def build():
    OUT.mkdir(exist_ok=True)
    # Do not export records, imported tables or user preferences. Workbooks
    # come from the same generators and reviewed resource as the app.
    with TemporaryDirectory(prefix='.demo-', dir=OUT) as temp:
        folder = Path(temp)
        os.environ.update(XBOSS_SALES_CSV='', XBOSS_LEARNING_DB=str(folder / 'unused.db'), XBOSS_MODEL='')
        sys.path.insert(0, str(ROOT / 'xf-sales-insight'))
        from app import hr_workbook, ops_review, ops_store, partner_io
        partners, meta = partner_io.demo()

        contents = {
            '打开演示.html': Path(__file__).with_name('index.html').read_bytes(),
            NAME + '-经营数据模板.xlsx': ops_store.template(),
            NAME + '-经营示例.xlsx': ops_store.template(True),
            NAME + '-经营问题评审.xlsx': ops_review.template(),
            NAME + '-人力数据模板.xlsx': hr_workbook.workbook(),
            NAME + '-人力示例.xlsx': hr_workbook.workbook(True),
            NAME + '-伙伴数据模板.xlsx': partner_io.workbook(),
            NAME + '-伙伴示例.xlsx': partner_io.workbook(partners, meta['as_of'], True),
            '人力数据与口径.md': (ROOT / 'xf-sales-insight/docs/人力数据与口径.md').read_bytes(),
            '伙伴经营.md': (ROOT / 'xf-sales-insight/docs/伙伴经营.md').read_bytes(),
            '专题问题与接口.md': (ROOT / 'xf-sales-insight/docs/专题问题与接口.md').read_bytes(),
        }
        report = (OUT / (NAME + '-经营简报.html')).read_text(encoding='utf-8-sig')
        if (not all(x in report for x in ('演示数据', '全部虚构', '429,120', 'demo-v5-1'))
                or any(x in report for x in ('AI-024', 'AR-202609-08', '<script', 'file:///'))):
            raise ValueError('请使用演示版本导出的匿名会议简报')
        extras = ('-tour.mp4', '-座舱实驾.mp4', '-经营驾驶舱.jpg', '-scenes.jpg', '-经营简报.html',
                  '-问题分析.jpg', '-人力驾驶舱.jpg', '-伙伴经营.jpg', '-数据接入.jpg', '-验收记录.md')
        path = folder / (TITLE + '.zip')
        with ZipFile(path, 'w', ZIP_DEFLATED, compresslevel=6) as bundle:
            for key, data in contents.items():
                bundle.writestr(TITLE + '/' + key, data)
            for suffix in extras:
                item = OUT / (NAME + suffix)
                mode = ZIP_STORED if item.suffix in ('.mp4', '.jpg') else ZIP_DEFLATED
                bundle.write(item, TITLE + '/' + item.name, compress_type=mode)
        with ZipFile(path) as bundle:
            if bundle.testzip() or len(bundle.namelist()) != len(contents) + len(extras):
                raise ValueError('请重新检查演示材料')
            expected = {TITLE + '/' + name for name in [*contents, *(NAME + x for x in extras)]}
            if set(bundle.namelist()) != expected:
                raise ValueError('演示材料有缺失或多余的文件')
            if any(item.file_size <= 0 for item in bundle.infolist()):
                raise ValueError('演示材料中有空文件')
        if (folder / 'unused.db').exists():
            raise RuntimeError('打包不应创建或读取运行库')
        path.replace(OUT / path.name)
        print(OUT / path.name)


if __name__ == '__main__':
    build()

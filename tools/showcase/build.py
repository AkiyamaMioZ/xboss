"""Bundle the verified v5.0 demo materials. Run from the source checkout."""
from pathlib import Path
import os
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'outputs'
NAME = 'xBoss-v5.0'
TITLE = NAME + '-演示材料'


def build():
    # Do not export records, imported tables or user preferences. Workbooks
    # come from the same generators and reviewed resource as the app.
    with TemporaryDirectory(prefix='.demo-', dir=OUT) as temp:
        folder = Path(temp)
        os.environ.update(XBOSS_SALES_CSV='', XBOSS_LEARNING_DB=str(folder / 'unused.db'), XBOSS_MODEL='')
        sys.path.insert(0, str(ROOT / 'xf-sales-insight'))
        from app import ops_review, ops_store

        contents = {
            '打开演示.html': Path(__file__).with_name('index.html').read_bytes(),
            NAME + '-经营数据模板.xlsx': ops_store.template(),
            NAME + '-经营示例.xlsx': ops_store.template(True),
            NAME + '-经营问题评审.xlsx': ops_review.template(),
        }
        report = (OUT / (NAME + '-经营简报.html')).read_text(encoding='utf-8-sig')
        if (not all(x in report for x in ('演示数据', '全部虚构', '429,120', 'demo-v5-1'))
                or any(x in report for x in ('AI-024', 'AR-202609-08', '<script', 'file:///'))):
            raise ValueError('请使用演示版本导出的匿名会议简报')
        path = folder / (TITLE + '.zip')
        with ZipFile(path, 'w', ZIP_DEFLATED, compresslevel=6) as bundle:
            for key, data in contents.items():
                bundle.writestr(TITLE + '/' + key, data)
            for suffix in ('-tour.mp4', '-座舱实驾.mp4', '-经营驾驶舱.jpg', '-scenes.jpg', '-经营简报.html', '-验收记录.md'):
                item = OUT / (NAME + suffix)
                mode = ZIP_STORED if item.suffix in ('.mp4', '.jpg') else ZIP_DEFLATED
                bundle.write(item, TITLE + '/' + item.name, compress_type=mode)
        with ZipFile(path) as bundle:
            if bundle.testzip() or len(bundle.namelist()) != 10:
                raise ValueError('请重新检查演示材料')
        if (folder / 'unused.db').exists():
            raise RuntimeError('打包不应创建或读取运行库')
        path.replace(OUT / path.name)
        print(OUT / path.name)


if __name__ == '__main__':
    build()

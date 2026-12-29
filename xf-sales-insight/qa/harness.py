"""A temporary loopback server for the optional browser tests."""
from contextlib import contextmanager
from http.server import ThreadingHTTPServer
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from threading import Thread


def full_layout(page):
    """Select the original workspace for tests exercising its additional tabs."""
    page.add_init_script("if (!localStorage.getItem('xboss-layout')) localStorage.setItem('xboss-layout', 'full')")


@contextmanager
def demo_server(*, fixture=None, live_model=False):
    with TemporaryDirectory(prefix='xboss-sales-') as tmp:
        os.environ['XBOSS_LEARNING_DB'] = str(Path(tmp) / 'feedback.sqlite')
        if not live_model:
            os.environ['XBOSS_MODEL'] = ''
            os.environ['XBOSS_CRM_API_BASE'] = ''
        os.environ.pop('XBOSS_SALES_CSV', None)
        if fixture is not None:
            os.environ['XBOSS_SALES_CSV'] = str(fixture)
        sys.dont_write_bytecode = True
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        # Read configuration only after isolating storage and model settings.
        from app.server import Handler, flow, learning

        port = int(os.getenv('XBOSS_QA_PORT', '0'))
        with ThreadingHTTPServer(('127.0.0.1', port), Handler) as server:
            learning.init()
            if not live_model:
                flow.warmup()
            worker = Thread(target=server.serve_forever, daemon=True)
            worker.start()
            try:
                yield f'http://127.0.0.1:{server.server_port}'
            finally:
                server.shutdown()
                worker.join()

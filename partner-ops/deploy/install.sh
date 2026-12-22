#!/usr/bin/env bash
# 仅更新本应用的两个用户服务。不会修改隧道、DNS、xBoss 主站或已有台账。
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
target="$HOME/.local/opt/xboss-partner"
units="$HOME/.config/systemd/user"
mkdir -p "$target/build" "$target/static" "$target/lib" "$units" "$HOME/.local/share/xboss-partner"
bash deploy/runtime.sh "$target/.venv"
if [[ -f node_modules/esbuild/package.json ]]; then node deploy/pack.mjs; fi
test -s build/demo.html || { echo '请先运行 pnpm install 和 pnpm build 或使用带预构建页面的发布包。' >&2; exit 1; }
install -m 600 server.py "$target/"
install -m 600 build/demo.html "$target/build/"
for asset in app.css app.js brief.js domain.js exchange.js fixtures.js icons.js index.html lucide-LICENSE.txt mark.svg pages.js share.js store.js ui.js; do
  install -m 600 "static/$asset" "$target/static/"
done
source_file="lib/ops_io.py"
if [[ ! -e "$source_file" ]]; then source_file="../xf-sales-insight/app/ops_io.py"; fi
install -m 600 "$source_file" "$target/lib/ops_io.py"
for unit in xboss-partner-local xboss-partner-demo; do
  install -m 600 "deploy/$unit.service" "$units/"
done
systemctl --user daemon-reload
systemctl --user enable xboss-partner-local.service xboss-partner-demo.service
systemctl --user restart xboss-partner-local.service xboss-partner-demo.service
for port in 8766 18766; do
  curl --retry 5 --retry-all-errors --retry-delay 1 --max-time 5 -fs "http://127.0.0.1:$port/healthz"
  echo
done

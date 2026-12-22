#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
dest="$1"
test -x "$dest/bin/python" || python3 -m venv "$dest"
options=()
if [[ -f wheels/waitress-3.0.2-py3-none-any.whl ]]; then
  options+=(--no-index --find-links wheels)
fi
"$dest/bin/python" -m pip install --disable-pip-version-check -q --only-binary :all: --require-hashes "${options[@]}" -r requirements.txt

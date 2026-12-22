#!/usr/bin/env bash
# 独立运行本机台账，默认使用 127.0.0.1:8766；测试时显式传入端口和数据库位置。
set -euo pipefail
umask 077
cd "$(dirname "$0")"
bash deploy/runtime.sh "$PWD/.venv"
exec .venv/bin/python -B server.py "$@"

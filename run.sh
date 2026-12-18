#!/bin/sh
set -eu
cd "$(dirname "$0")/xf-sales-insight"
exec sh ./run.sh "$@"

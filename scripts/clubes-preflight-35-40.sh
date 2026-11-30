#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
python3 scripts/clubes-validar-migracoes.py
python3 -m unittest discover -s scripts -p 'test-clubes-consolidar.py' -v
if [ -x node_modules/.bin/tsc ]; then npm run typecheck; else echo 'AVISO: node_modules ausente, typecheck não executado'; fi
printf '\nPreflight local concluído (não inclui banco, Asaas nem E2E).\n'

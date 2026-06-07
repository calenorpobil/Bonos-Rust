#!/usr/bin/env bash
# Ejecuta la secuencia completa de la Fase 1 contra el validador local.
# Requiere que 'solana-test-validator' esté corriendo en otra terminal.
# Uso:
#   bash scripts/run-fase1.sh          # secuencia completa (npm run test)
#   bash scripts/run-fase1.sh dev      # solo un paso: dev|balance|compra|transfer|cupon
set -euo pipefail

cd "$(dirname "$0")/.."

# Comprobar que el validador responde
if ! solana cluster-version --url http://127.0.0.1:8899 >/dev/null 2>&1; then
  echo "✗ No se detecta el validador local en 127.0.0.1:8899." >&2
  echo "  Arráncalo primero:  bash scripts/start-validator.sh" >&2
  exit 1
fi
echo "✓ Validador local detectado."
echo

if [[ -n "${1:-}" ]]; then
  echo "== Ejecutando paso: $1 =="
  npm run "$1"
else
  echo "== Ejecutando secuencia completa (dev → balance → compra → transfer → cupon → balance) =="
  npm run test
fi

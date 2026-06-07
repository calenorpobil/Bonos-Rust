#!/usr/bin/env bash
# Fase 1 - Comprobación de prerrequisitos e instalación de dependencias.
# Uso (desde WSL):  bash scripts/setup.sh
set -euo pipefail

# Situarse en la raíz del proyecto (carpeta padre de este script)
cd "$(dirname "$0")/.."
echo "Proyecto: $(pwd)"
echo

echo "== Comprobando prerrequisitos =="

if ! command -v node >/dev/null 2>&1; then
  echo "✗ Node.js no encontrado. Instala Node >= 18." >&2
  exit 1
fi
echo "  node    : $(node --version)"

if ! command -v npm >/dev/null 2>&1; then
  echo "✗ npm no encontrado." >&2
  exit 1
fi
echo "  npm     : $(npm --version)"

if ! command -v solana >/dev/null 2>&1; then
  echo "✗ Solana CLI no encontrada. Instálala: https://solana.com/docs/intro/installation" >&2
  exit 1
fi
echo "  solana  : $(solana --version)"

if ! command -v solana-test-validator >/dev/null 2>&1; then
  echo "✗ solana-test-validator no encontrado (viene con la Solana CLI)." >&2
  exit 1
fi

echo
echo "== Apuntando Solana al validador local =="
solana config set --url localhost >/dev/null
echo "  ✓ solana config -> localhost"

echo
echo "== Instalando dependencias npm =="
npm install

echo
echo "✓ Setup completado."
echo "  1) Arranca el validador en OTRA terminal:  bash scripts/start-validator.sh"
echo "  2) Ejecuta la Fase 1:                       bash scripts/run-fase1.sh"

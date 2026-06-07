#!/usr/bin/env bash
# Arranca el validador local de Solana. Déjalo corriendo en su propia terminal.
#
# IMPORTANTE (WSL): el ledger NO puede vivir en /mnt/c (sistema de archivos de
# Windows) porque solana-test-validator usa ficheros mapeados en memoria/fsync
# que fallan ahí ("admin.rpc does not exist"). Por eso colocamos el ledger en
# el sistema de archivos nativo de Linux ($HOME).
#
# Uso:
#   bash scripts/start-validator.sh           # arranque normal (persistente)
#   bash scripts/start-validator.sh --reset    # empieza de cero (borra el ledger)
set -euo pipefail

LEDGER_DIR="$HOME/solana-test-ledger"

if [[ "${1:-}" == "--reset" ]]; then
  echo "== Arrancando validador con --reset (ledger limpio) =="
  echo "   Ledger: $LEDGER_DIR"
  echo "   (recuerda borrar también wallets/ y token-info.json si quieres empezar de cero)"
  exec solana-test-validator --ledger "$LEDGER_DIR" --reset
else
  echo "== Arrancando validador (persistente) =="
  echo "   Ledger: $LEDGER_DIR"
  echo "   Pulsa Ctrl+C para detenerlo."
  exec solana-test-validator --ledger "$LEDGER_DIR"
fi

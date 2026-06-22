#!/usr/bin/env bash
# Sincroniza el código fuente de la web desde el repo de Windows al clon que
# usa el runtime en WSL (/home/carlos/web). El server Next.js corre desde ahí,
# así que editar el repo de Windows NO afecta al runtime hasta correr esto.
#
# Solo copia código fuente y config. NUNCA toca:
#   - node_modules  (se instala una sola vez en WSL)
#   - .next         (build cache del dev server)
#   - .env.local    (configuración de DEVNET propia del runtime)
#
# Uso desde WSL:      bash scripts/sync-web-to-wsl.sh
# Uso desde Windows:  wsl bash "/mnt/c/Users/Carlos/Documents/proyectos/CodeCrypto/Bonos/scripts/sync-web-to-wsl.sh"
set -euo pipefail

SRC="/mnt/c/Users/Carlos/Documents/proyectos/CodeCrypto/Bonos/web"
DST="/home/carlos/web"

if [[ ! -d "$SRC" ]]; then echo "ERROR: no existe el origen $SRC" >&2; exit 1; fi
if [[ ! -d "$DST" ]]; then echo "ERROR: no existe el destino $DST" >&2; exit 1; fi

# Directorios de código fuente: se reemplazan completos para arrastrar borrados.
DIRS=(app components lib idl)
# Ficheros de configuración (NO incluye .env.local a propósito).
FILES=(next.config.mjs tailwind.config.ts postcss.config.mjs tsconfig.json package.json)

for d in "${DIRS[@]}"; do
  if [[ -d "$SRC/$d" ]]; then
    rm -rf "${DST:?}/$d"
    cp -r "$SRC/$d" "$DST/$d"
    echo "  dir  $d"
  fi
done

for f in "${FILES[@]}"; do
  if [[ -f "$SRC/$f" ]]; then
    cp "$SRC/$f" "$DST/$f"
    echo "  file $f"
  fi
done

echo "Sync completado: $SRC -> $DST"
echo "Si cambiaste dependencias (package.json), corre 'npm install' en $DST."

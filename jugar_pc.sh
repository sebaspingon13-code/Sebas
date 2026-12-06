#!/usr/bin/env bash
cd "$(dirname "$0")"
PORT=8088
echo "Iniciando servidor local en http://127.0.0.1:$PORT ..."
(sleep 1 && (xdg-open "http://127.0.0.1:$PORT/index.html" >/dev/null 2>&1 || true)) &
if command -v python3 >/dev/null 2>&1; then
  exec python3 -m http.server "$PORT" --bind 127.0.0.1
elif command -v php >/dev/null 2>&1; then
  exec php -S "127.0.0.1:$PORT"
else
  echo "Instala python3 o php para abrir el servidor local."
fi

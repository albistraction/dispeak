#!/bin/sh
# Instala o Dispeak para o usuário atual (sem sudo): executável em ~/.local/bin,
# atalho no menu de aplicativos e ícone. `./install.sh --remove` desinstala.
# Os dados do app (~/.local/share/dispeak) ficam; apague à mão se quiser.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
bin="$HOME/.local/bin/dispeak"
desktop="${XDG_DATA_HOME:-$HOME/.local/share}/applications/dispeak.desktop"
icon="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/512x512/apps/dispeak.png"

if [ "${1:-}" = "--remove" ]; then
  rm -f "$bin" "$desktop" "$icon"
  echo "Dispeak removido."
  exit 0
fi

install -Dm755 "$here/dispeak" "$bin"
# Caminho absoluto no atalho: ~/.local/bin nem sempre está no PATH da sessão gráfica.
mkdir -p "$(dirname "$desktop")"
sed "s|^Exec=dispeak\$|Exec=$bin|" "$here/dispeak.desktop" > "$desktop"
chmod 644 "$desktop"
install -Dm644 "$here/dispeak.png" "$icon"
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$(dirname "$desktop")" >/dev/null 2>&1 || true

echo "Dispeak instalado. Abra pelo menu de aplicativos ou rode: $bin"
if ! command -v google-chrome-stable >/dev/null 2>&1 && ! command -v google-chrome >/dev/null 2>&1 \
   && ! command -v chromium >/dev/null 2>&1 && ! command -v chromium-browser >/dev/null 2>&1; then
  echo "Aviso: o Dispeak precisa do Google Chrome ou do Chromium instalado (pacote deb/rpm)."
fi

#!/bin/zsh
set -eu
cd -- "${0:A:h}"

# Finder starts Terminal with a different PATH from an existing login shell.
export PATH="$PATH:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin"
app_cli="$(command -v herdr-app || true)"
if [[ -z "$app_cli" ]]; then
  app_cli="/Applications/Herdr.app/Contents/MacOS/Herdr"
fi
if [[ ! -x "$app_cli" ]]; then
  print -u2 "Herdr 앱을 찾을 수 없습니다. Herdr를 설치한 뒤 다시 실행하세요."
  exit 1
fi

if ! "$app_cli" status >/dev/null 2>&1; then
  open -a Herdr
  for attempt in {1..20}; do
    if "$app_cli" status >/dev/null 2>&1; then break; fi
    sleep 0.5
  done
  if ! "$app_cli" status >/dev/null 2>&1; then
    print -u2 "Herdr 창에 연결할 수 없습니다. Herdr 창을 연 뒤 다시 실행하세요."
    exit 1
  fi
fi

HERDR_APP_CLI="$app_cli" python3 install.py --menu --activate

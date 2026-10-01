#!/usr/bin/env bash
# Orkestra CLI'ını kurulu AO'nun AO_* ortamından arındırılmış çalıştırır.
# Kullanım: ORKESTRA_BIN=/yol/orkestra.exe scripts/orkestra.sh status
for v in $(env | grep -o '^AO_[A-Z_]*'); do unset "$v"; done
exec "${ORKESTRA_BIN:-$(dirname "$0")/../.orkbuild/orkestra.exe}" "$@"

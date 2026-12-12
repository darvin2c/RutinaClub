#!/usr/bin/env bash
# El barrido del pulido: toda la suite a 360 dp con la letra al 130 % (PULIDO=true, ver
# test/support/harness.dart). Falla si algo desborda; las pruebas que fallan por otra cosa a ese
# tamaño (un buscador que supone 400 dp) no lo hacen fallar, se listan aparte.
set -uo pipefail
cd "$(dirname "$0")/.."
out=$(mktemp)
flutter test --dart-define=PULIDO=true -r expanded > "$out" 2>&1
n=$(grep -c '^DESBORDE ' "$out" || true)
f=$(grep -c ' \[E\]$' "$out" || true)
echo "Barrido 360/130: $n desbordes; $f pruebas no llegan al final a ese tamaño."
if [ "$n" != 0 ]; then
  grep '^DESBORDE ' "$out" | sort | uniq -c
  exit 1
fi

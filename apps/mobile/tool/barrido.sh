#!/usr/bin/env bash
# El barrido del pulido: toda la suite a 360 dp con la letra al 130 % (PULIDO=true, ver
# test/support/harness.dart). Tiene que pasar entera y sin un solo desborde: cada desborde sale
# con su lib/…:línea.
set -uo pipefail
cd "$(dirname "$0")/.."
out=$(mktemp)
flutter test --dart-define=PULIDO=true -r expanded > "$out" 2>&1
status=$?
n=$(grep -c '^DESBORDE ' "$out" || true)
f=$(grep ' \[E\]$' "$out" | sed -E 's/^[0-9:]+ \+[0-9]+ (~[0-9]+ )?-[0-9]+: //' | sort -u)
echo "Barrido 360/130: $n desbordes; $(printf '%s' "$f" | grep -c . || true) pruebas fallan a ese tamaño."
[ "$n" != 0 ] && grep '^DESBORDE ' "$out" | sort | uniq -c
[ -n "$f" ] && printf '%s\n' "$f"
if [ "$n" != 0 ] || [ "$status" != 0 ]; then
  [ "$status" != 0 ] && [ -z "$f" ] && tail -40 "$out"
  exit 1
fi

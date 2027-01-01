#!/usr/bin/env bash
# Lance TOUS les tests du serveur en 4 groupes en même temps, chacun dans sa propre
# base de test (moftal_test_1 … moftal_test_4, recréées à chaque fois).
# Échoue si un seul test échoue. « npm test » les lance toujours un par un.
set -uo pipefail
cd "$(dirname "$0")/.."
case "${DB_HOST:-}" in localhost|127.0.0.1) ;; *) echo "DB_HOST doit être localhost : ces bases sont effacées."; exit 1 ;; esac
export PGPASSWORD="${DB_PASSWORD:-}"
GROUPES=4
sortie=$(mktemp -d)
fichiers=(tests/*.test.js)
pids=()
for ((g = 0; g < GROUPES; g++)); do
  base="moftal_test_$((g + 1))"
  psql -q -v ON_ERROR_STOP=1 -h "$DB_HOST" -p "${DB_PORT:-5432}" -U "$DB_USER" -d postgres \
    -c "DROP DATABASE IF EXISTS $base" -c "CREATE DATABASE $base" 2>&1 || exit 1
  lot=()
  for ((i = g; i < ${#fichiers[@]}; i += GROUPES)); do lot+=("${fichiers[i]}"); done
  DB_NAME="$base" node --test --test-concurrency=1 --test-reporter=spec \
    --experimental-test-module-mocks "${lot[@]}" > "$sortie/$g" 2>&1 &
  pids+=($!)
done
echec=0
for ((g = 0; g < GROUPES; g++)); do
  if wait "${pids[g]}"; then etat="✅"; else etat="❌"; echec=1; fi
  echo "::group::$etat Groupe $((g + 1))"; cat "$sortie/$g"; echo "::endgroup::"
  grep -E '^ℹ (tests|pass|fail|skipped) ' "$sortie/$g" | tr '\n' ' '; echo "$etat"
done
exit $echec

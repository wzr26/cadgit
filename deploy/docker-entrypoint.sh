#!/bin/sh
# Entrypoint image cadgit (P9-01): migrate (idempotent) roi moi mo cong.
set -eu

echo "cadgit: chay migration..."
node server/dist/migrate.js

echo "cadgit: khoi dong server..."
exec node server/dist/index.js

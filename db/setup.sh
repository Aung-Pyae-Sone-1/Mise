#!/bin/sh
# Docker Compose setup (db/Dockerfile): migrations, then the demo seed, but only
# into a database without the demo business, so existing data is never touched.
set -eu
node migrate.js
if [ -z "$(psql "$DATABASE_URL" -tAc "SELECT 1 FROM businesses WHERE name = 'Mise Trattoria'")" ]; then
  psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 -f seeds/001_demo.sql
  echo "Demo data loaded."
else
  echo "Demo data already there: left as it is."
fi

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// Without this check, pg would quietly connect to a default local database,
// which could be a different Postgres server than the one you meant.
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Run with: npm run migrate');
  process.exit(1);
}

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });

const LOCK_ID = 727274; // any fixed number: two runners using it cannot run at the same time
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

async function main() {
  await client.connect();
  await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);

  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename   text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
  await client.query('ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text');

  const { rows } = await client.query('SELECT filename, checksum FROM schema_migrations');
  const applied = new Map(rows.map((r) => [r.filename, r.checksum]));

  const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort();

  for (const file of files) {
    const sql = await fs.readFile(path.join(dir, file), 'utf8');
    const checksum = sha256(sql);

    if (applied.has(file)) {
      const saved = applied.get(file);
      if (saved === null) {
        // applied before checksums existed: remember what the file looks like now
        await client.query('UPDATE schema_migrations SET checksum = $1 WHERE filename = $2', [checksum, file]);
      } else if (saved !== checksum) {
        throw new Error(`${file} was changed after it was applied. Never edit an applied migration; add a new file.`);
      }
      console.log(`skip    ${file}`);
      continue;
    }

    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)', [file, checksum]);
      await client.query('COMMIT');
      console.log(`applied ${file}`);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      console.error(`FAILED  ${file}: ${err.message}`);
      process.exitCode = 1;
      break;
    }
  }
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => client.end());

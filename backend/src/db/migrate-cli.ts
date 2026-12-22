import 'dotenv/config';
import { Pool } from 'pg';
import { runMigrations } from './migrate';

(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const applied = await runMigrations(pool);
  console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date');
  await pool.end();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

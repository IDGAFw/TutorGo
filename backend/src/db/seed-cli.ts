import 'dotenv/config';
import { Pool } from 'pg';
import { runMigrations } from './migrate';
import { DEMO_PASSWORD, seedDemo, seedLoad } from './seed';

(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await runMigrations(pool);
  await seedDemo(pool);
  console.log(`Demo data ready. Accounts: admin@/student@/anna@/mikhail@/dana@tutorgo.kz, password ${DEMO_PASSWORD}`);
  if (process.argv.includes('--load')) {
    await seedLoad(pool);
    console.log('Load dataset seeded (1000 tutors / ~10000 bookings)');
  }
  await pool.end();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

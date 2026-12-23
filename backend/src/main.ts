import 'dotenv/config';
import { Pool } from 'pg';
import { createApp, setupSwagger } from './bootstrap';
import { runMigrations } from './db/migrate';

async function main() {
  if (process.env.AUTO_MIGRATE !== 'false') {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const applied = await runMigrations(pool);
    if (applied.length) console.log(`Applied migrations: ${applied.join(', ')}`);
    await pool.end();
  }
  const app = await createApp();
  setupSwagger(app);
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  console.log(`TutorGo API on :${port}  (Swagger UI: /docs)`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});

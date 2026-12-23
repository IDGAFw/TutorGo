// Starts an isolated embedded PostgreSQL once for the e2e project (skipped if TEST_DATABASE_URL is set).
module.exports = async () => {
  if (process.env.TEST_DATABASE_URL) return;
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const port = 54000 + (process.pid % 900);
  const pg = new EmbeddedPostgres({ databaseDir: `/tmp/tutorgo-pg-${process.pid}`, user: 'tg', password: 'tg', port, persistent: false });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('tutorgo_test');
  globalThis.__PG__ = pg;
  process.env.TEST_DATABASE_URL = `postgres://tg:tg@localhost:${port}/tutorgo_test`;
};

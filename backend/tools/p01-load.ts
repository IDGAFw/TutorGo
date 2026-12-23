/**
 * P-01 load measurement (docs/09-verification-plan.md): seeds 1000 tutors / 10000 bookings, then drives the
 * search API at a fixed rate and reports p50/p95/p99 and the error rate. Uses embedded PostgreSQL unless
 * DATABASE_URL is provided. Env: WARMUP_S (30), MEASURE_S (300), RPS (10), OUT (report path).
 */
import { writeFileSync } from 'fs';
import os from 'os';
import { Pool } from 'pg';

const dynamicImport = new Function('s', 'return import(s)') as (s: string) => Promise<any>;
const num = (k: string, d: number) => Number(process.env[k] ?? d);

const queries = [
  'subject=math', 'subject=physics&minPrice=1500&maxPrice=3500', 'subject=english&minRating=4&format=online',
  'minRating=4.5&verifiedOnly=true', 'subject=chemistry&format=offline&pageSize=20', 'maxPrice=2500&page=2',
  'subject=informatics&minPrice=2000&minRating=3.5&verifiedOnly=true', 'format=online&page=3&pageSize=24',
];

const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

async function main() {
  let url = process.env.DATABASE_URL;
  let pg: any;
  if (!url) {
    const { default: EmbeddedPostgres } = await dynamicImport('embedded-postgres');
    pg = new EmbeddedPostgres({ databaseDir: '/tmp/tutorgo-p01', user: 'tg', password: 'tg', port: 54999, persistent: false });
    await pg.initialise();
    await pg.start();
    await pg.createDatabase('p01');
    url = 'postgres://tg:tg@localhost:54999/p01';
  }
  Object.assign(process.env, {
    DATABASE_URL: url, JWT_ACCESS_SECRET: 'p01-secret-p01-secret-p01-secret-xx', PAYMENT_WEBHOOK_SECRET: 'p01', NODE_ENV: 'test',
    THROTTLE_LIMIT: '1000000', AUTH_THROTTLE_LIMIT: '1000000',
  });
  const pool = new Pool({ connectionString: url });
  const { runMigrations } = await import('../src/db/migrate');
  const { seedLoad } = await import('../src/db/seed');
  await runMigrations(pool);
  const t0 = Date.now();
  await seedLoad(pool, 1000, 10000);
  const counts = (await pool.query(`SELECT (SELECT count(*) FROM tutor_profiles) AS tutors, (SELECT count(*) FROM bookings) AS bookings`)).rows[0];
  const version = (await pool.query('SELECT version()')).rows[0].version;
  console.log(`Seeded in ${Date.now() - t0} ms:`, counts);
  await pool.query('ANALYZE');

  const { createApp } = await import('../src/bootstrap');
  const app = await createApp();
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();

  const warmup = num('WARMUP_S', 30), measure = num('MEASURE_S', 300), rps = num('RPS', 10);
  const lat: number[] = [];
  let errors = 0, sent = 0;
  const fire = async (record: boolean, i: number) => {
    const s = process.hrtime.bigint();
    try {
      const r = await fetch(`${base}/tutors?${queries[i % queries.length]}`);
      await r.arrayBuffer();
      if (record) {
        lat.push(Number(process.hrtime.bigint() - s) / 1e6);
        if (r.status !== 200) errors++;
      }
    } catch {
      if (record) errors++;
    }
  };
  const run = async (seconds: number, record: boolean) => {
    const pending: Promise<void>[] = [];
    const start = Date.now();
    for (let i = 0; Date.now() - start < seconds * 1000; i++) {
      pending.push(fire(record, sent++));
      await new Promise((r) => setTimeout(r, 1000 / rps));
    }
    await Promise.all(pending);
  };
  console.log(`Warm-up ${warmup}s, measuring ${measure}s at ${rps} req/s ...`);
  await run(warmup, false);
  await run(measure, true);

  const sorted = [...lat].sort((a, b) => a - b);
  const report = {
    test: 'P-01', date: new Date().toISOString(), dataset: counts, version,
    environment: { cpu: os.cpus()[0].model, cores: os.cpus().length, ramGB: Math.round(os.totalmem() / 2 ** 30), os: `${os.type()} ${os.release()}`, node: process.version },
    config: { warmupSeconds: warmup, measureSeconds: measure, requestsPerSecond: rps, queryMix: queries },
    samples: sorted.length, errors, errorRate: errors / Math.max(1, sorted.length),
    latencyMs: { p50: pct(sorted, 50), p95: pct(sorted, 95), p99: pct(sorted, 99), max: sorted[sorted.length - 1] },
    verdict: pct(sorted, 95) <= 500 && errors / Math.max(1, sorted.length) <= 0.01 ? 'PASS (p95 <= 500 ms, errors <= 1%)' : 'FAIL',
  };
  console.log(JSON.stringify(report, null, 2));
  writeFileSync(process.env.OUT ?? 'p01-result.json', JSON.stringify(report, null, 2));
  await app.close();
  await pool.end();
  if (pg) await pg.stop();
}
main().catch((e) => { console.error(e); process.exit(1); });

import 'dotenv/config';
import { writeFileSync } from 'fs';
import { buildOpenApi, createApp } from './bootstrap';

(async () => {
  const app = await createApp();
  await app.init();
  writeFileSync(process.argv[2] ?? 'openapi.json', JSON.stringify(buildOpenApi(app), null, 2));
  await app.close();
})();

// Settings from the environment: PORT (3000), HOST (127.0.0.1), DB_PATH (data/app.db), SAMPLE_DATA (true unless 'false').
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;

export const config = {
  port: Number(env.PORT ?? 3000),
  host: env.HOST ?? '127.0.0.1',
  dbPath: env.DB_PATH ? path.resolve(env.DB_PATH) : path.join(root, 'data', 'app.db'),
  sampleData: env.SAMPLE_DATA !== 'false',
};

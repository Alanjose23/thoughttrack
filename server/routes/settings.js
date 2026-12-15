// The app name and the sample-data flag (spec 8.3). Mounted at /api by app.js.
// Routes: /settings (GET, PATCH).
import { Router } from 'express';
import { transaction } from '../db.js';
import * as v from '../validate.js';

export function settingsRouter(db) {
  const router = Router();

  const readSettings = () => {
    const get = (key) => db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value;
    return { appName: get('app_name') ?? 'Inward', sampleData: get('sample_data') === '1' };
  };
  const put = (key, value) =>
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);

  router.get('/settings', (req, res) => res.json(readSettings()));

  router.patch('/settings', (req, res) => {
    const appName = v.text(req.body, 'appName', { label: 'App name', allowEmpty: false, max: 40 });
    const sampleData = v.boolean(req.body, 'sampleData', { label: 'sampleData' });
    transaction(db, () => {
      if (appName !== undefined) put('app_name', appName);
      if (sampleData !== undefined) put('sample_data', sampleData ? '1' : '0');
    });
    res.json(readSettings());
  });

  return router;
}

// Opens the database and listens. Imported by index.js after the Node version check.
import { createApp } from './app.js';
import { config } from './config.js';
import { openDatabase } from './db.js';
import { seedIfNew } from './seed.js';

const db = openDatabase(config.dbPath);
seedIfNew(db, { withSampleData: config.sampleData });
const server = createApp(db).listen(config.port, config.host, () => {
  console.log(`Inward is running at http://${config.host}:${config.port}`);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. Stop the other program, or start Inward on another port, for example: PORT=3001 npm start`);
  } else {
    console.error(error);
  }
  process.exit(1);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close();
    db.close();
    process.exit(0);
  });
}

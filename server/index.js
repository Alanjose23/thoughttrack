// Checks the Node version, then starts the server. start.js is imported afterwards because
// db.js needs node:sqlite, which older versions don't have.
const [major, minor] = process.versions.node.split('.').map(Number);

if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Inward needs Node.js 22.13 or newer, and this is ${process.versions.node}. Install a newer Node from https://nodejs.org, then run npm start again.`);
  process.exit(1);
}

await import('./start.js');

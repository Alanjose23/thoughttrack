// Runs the whole API suite against the demo's in-browser mock, so it can't drift from the server.
process.env.API_BACKEND = 'demo';
await import('./api.test.js?demo'); // a distinct URL makes a second copy of the suite

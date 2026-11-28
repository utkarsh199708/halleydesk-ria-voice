/* `npm run demo`: start the server in demo mode with settings that need no setup. Anything
   already set in the environment wins, so PORT=9000 npm run demo works. Nothing is dialled
   or sent; sample data only. */
process.env.DEMO ??= 'true';
process.env.APP_ENV ??= 'development';
process.env.DATA_DIR ??= './data/demo';
process.env.PORT ??= '8080';
await import('../src/server/main.js');

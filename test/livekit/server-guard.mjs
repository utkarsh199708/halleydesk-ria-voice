/* Runs the LiveKit server for a test and makes sure it dies with the test process.

     node server-guard.mjs <livekit-server binary> <server arguments...>

   The test process holds this process's standard input open. When it closes (the test stopped the
   server, or the test process ended in any way, including being killed), the server is stopped:
   two SIGTERMs (the second makes LiveKit skip its drain), then SIGKILL. Killing the server from here
   works the same on Linux, macOS and Windows, where a signal sent to this process could not be
   handled and would leave the server running. */
import { spawn } from 'node:child_process';

const [bin, ...args] = process.argv.slice(2);
if (!bin) { console.error('usage: node server-guard.mjs <livekit-server> [args...]'); process.exit(2); }

const server = spawn(bin, args, { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
server.on('error', (e) => { console.error('spawn error: ' + e.message); process.exit(1); });
server.on('exit', (code, signal) => process.exit(code ?? (signal ? 0 : 1)));

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  server.kill('SIGTERM');
  setTimeout(() => server.kill('SIGTERM'), 200).unref();
  setTimeout(() => server.kill('SIGKILL'), 2000).unref();
}
process.stdin.on('end', stop);
process.stdin.on('close', stop);
process.stdin.on('error', stop);
process.stdin.resume();
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, stop);

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';

export async function localRuntime(extraEnv = {}, port = '0') {
  const mongo = await MongoMemoryServer.create();
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: { ...process.env, PORT: port, MONGODB_URI: mongo.getUri('relay'), JWT_SECRET: randomBytes(32).toString('hex'), ...extraEnv },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  child.stdout.setEncoding('utf8');
  let stopping;
  const stop = () => stopping ||= (async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    await mongo.stop();
  })();
  try {
    const address = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Relay did not start within 20 seconds')), 20_000);
      let output = '';
      child.stdout.on('data', chunk => {
        output += chunk;
        const match = output.match(/Relay API listening on port (\d+)/);
        if (match) {
          clearTimeout(timer);
          resolve(`http://127.0.0.1:${match[1]}`);
        }
      });
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`Relay exited with code ${code}`)); });
    });
    return { address, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

import { localRuntime } from '../test/runtime.js';

const runtime = await localRuntime({ CLIENT_ORIGIN: 'http://localhost:5173' }, process.env.PORT || '4000');
console.log(`Relay is ready at ${runtime.address}`);
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => { await runtime.stop(); process.exit(0); });
}
await new Promise(() => {});

/** Heavy work for characters, in a thread of its own: looking at pictures, and cleaning up models. */
import { parentPort, workerData } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';

const vision = () => import(workerData && workerData.vision ? pathToFileURL(workerData.vision).href : './vision.mjs');
const bytes = (b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength);

const ops = {
  inspect: async (img) => (await vision()).inspect(bytes(img)),
  colours: async (img) => (await vision()).colours(bytes(img)),
  coloursLight: async (img) => (await vision()).colours(bytes(img), true),
  async clean(glb, step) {
    const [{ clean }, { check }] = await Promise.all([import('./clean.mjs'), import('./check.mjs')]);
    const { files, meta, meshes } = await clean(bytes(glb), (p) => step('clean', p));
    step('test', 0);
    const { ok, problems } = check(meta, meshes);
    return { files, meta, ok, problems };
  },
};

parentPort.on('message', async ({ id, op, data }) => {
  try {
    const result = await ops[op](data, (name, p) => parentPort.postMessage({ id, step: name, p }));
    parentPort.postMessage({ id, result });
  } catch (err) {
    parentPort.postMessage({ id, error: { name: err.constructor.name, message: err.message } });
  }
});

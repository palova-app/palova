// jsdom + les classes web de Node (Request, Response…) que jsdom n'a pas : il les faut pour
// charger `next/server`, donc pour tester `proxy.ts`.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const JSDOMEnvironment = require('jest-environment-jsdom').default;

module.exports = class extends JSDOMEnvironment {
  async setup() {
    await super.setup();
    for (const name of ['Request', 'Response', 'Headers', 'fetch', 'TextEncoder', 'TextDecoder', 'ReadableStream', 'URL', 'URLSearchParams', 'Uint8Array']) {
      this.global[name] = globalThis[name];
    }
    Object.defineProperty(this.global, 'crypto', { value: globalThis.crypto, configurable: true });
  }
};

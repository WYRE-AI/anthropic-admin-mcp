import { setTransport } from '../egress.js';

setTransport((url, init) => globalThis.fetch(url, { ...init, redirect: 'manual' }));

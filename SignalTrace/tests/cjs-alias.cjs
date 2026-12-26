// Resolves '@/...' imports in the compiled test build and stubs react-native.
const Module = require('node:module');
const path = require('node:path');
const outRoot = process.env.ST_TEST_OUT || '/tmp/st-test/src';
const storage = new Map();
const rnMock = {
  NativeModules: {
    SignalTraceDeviceInfo: {
      OPENCELLID_API_KEY: process.env.TEST_BUILD_OPENCELLID || '',
      WIGLE_API_TOKEN: process.env.TEST_BUILD_WIGLE || '',
      SIGNALTRACE_API_BASE_URL: '',
      getStorageItem: async (k) => (storage.has(k) ? storage.get(k) : null),
      setStorageItem: async (k, v) => { storage.set(k, v); return true; },
      removeStorageItem: async (k) => { storage.delete(k); return true; },
    },
  },
  NativeEventEmitter: class { addListener() { return { remove() {} }; } },
  Share: { share: async () => ({}) },
  Platform: { OS: 'android' },
};
global.__stTestStorage = storage;
const orig = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === 'react-native') return require.resolve('./rn-mock.cjs');
  if (request === '@react-native-community/netinfo') return require.resolve('./netinfo-mock.cjs');
  if (request.startsWith('@/')) return orig.call(this, path.join(outRoot, request.slice(2)), ...rest);
  return orig.call(this, request, ...rest);
};

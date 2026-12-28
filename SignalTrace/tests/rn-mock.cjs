const storage = global.__stTestStorage || new Map();
exports.NativeModules = {
  SignalTraceDeviceInfo: {
    OPENCELLID_API_KEY: process.env.TEST_BUILD_OPENCELLID || '',
    WIGLE_API_TOKEN: process.env.TEST_BUILD_WIGLE || '',
    SIGNALTRACE_API_BASE_URL: '',
    getStorageItem: async (k) => (storage.has(k) ? storage.get(k) : null),
    setStorageItem: async (k, v) => { storage.set(k, v); return true; },
    removeStorageItem: async (k) => { storage.delete(k); return true; },
  },
};
exports.NativeModules.SignalTraceBleScanner = {
  isSupported: async () => true, startScan: async () => true, stopScan: async () => true,
};
const listeners = new Map();
exports.NativeEventEmitter = class {
  addListener(name, fn) { listeners.set(name, fn); return { remove: () => listeners.delete(name) }; }
};
exports.__emit = (name, payload) => listeners.get(name)?.(payload);
exports.Share = { share: async () => ({}) };
exports.Platform = { OS: 'android' };
exports.__storage = storage;

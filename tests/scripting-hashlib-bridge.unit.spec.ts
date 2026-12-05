import { expect, test } from 'vitest';

import { createBrythonMinimalVfsPlugin } from '../src/plugins/scripting/brython-minimal-vfs-plugin';
import {
  createScriptingHashlibBridge,
  HASHLIB_ALGORITHM_NAMES,
  type CryptoJsHasherFactories,
  type HvyScriptingHashlibBridge,
} from '../src/plugins/scripting/hashlib-bridge';

// Vitest does not run the Vite plugins, so the virtual module is imported from the plugin's own output.
async function createBridgeFromBrythonRollups(): Promise<HvyScriptingHashlibBridge> {
  const plugin = createBrythonMinimalVfsPlugin();
  const moduleSource = plugin.load(plugin.resolveId('virtual:hvy-brython-crypto-js') ?? '') ?? '';
  const { default: factories } = await import(
    /* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(moduleSource).toString('base64')}`
  ) as { default: CryptoJsHasherFactories };
  return createScriptingHashlibBridge(factories);
}

const ALL_BYTE_VALUES_HEX = Buffer.from(Array.from({ length: 256 }, (_, index) => index)).toString('hex');

test('hashlib bridge matches CPython digests for every byte value', async () => {
  const bridge = await createBridgeFromBrythonRollups();

  const result = Object.fromEntries(HASHLIB_ALGORITHM_NAMES.map((name) => {
    const hasher = bridge.create(name);
    hasher.update(ALL_BYTE_VALUES_HEX);
    return [name, { hexdigest: hasher.hexdigest(), digestSize: hasher.digestSize, blockSize: hasher.blockSize }];
  }));

  // Expected digests come from CPython: hashlib.new(name, bytes(range(256))).hexdigest()
  expect(result).toEqual({
    md5: { hexdigest: 'e2c865db4162bed963bfaa9ef6ac18f0', digestSize: 16, blockSize: 64 },
    sha1: { hexdigest: '4916d6bdb7f78e6803698cab32d1586ea457dfc8', digestSize: 20, blockSize: 64 },
    sha224: { hexdigest: '88702e63237824c4eb0d0fcfe41469a462493e8beb2a75bbe5981734', digestSize: 28, blockSize: 64 },
    sha256: { hexdigest: '40aff2e9d2d8922e47afd4648e6967497158785fbd1da870e7110266bf944880', digestSize: 32, blockSize: 64 },
    sha384: {
      hexdigest: 'ffdaebff65ed05cf400f0221c4ccfb4b2104fb6a51f87e40be6c4309386bfdec2892e9179b34632331a59592737db5c5',
      digestSize: 48,
      blockSize: 128,
    },
    sha512: {
      hexdigest: '1e7b80bc8edc552c8feeb2780e111477e5bc70465fac1a77b29b35980c3f0ce4a036a6c9462036824bd56801e62af7e9feba5c22ed8a5af877bf7de117dcac6d',
      digestSize: 64,
      blockSize: 128,
    },
  });
});

test('hashlib bridge hashers keep streaming after a digest and copy independently', async () => {
  const bridge = await createBridgeFromBrythonRollups();
  const hasher = bridge.create('sha256');
  hasher.update(Buffer.from('abc').toString('hex'));
  const copied = hasher.copy();

  const digestBeforeMoreInput = hasher.hexdigest();
  hasher.update(Buffer.from('de').toString('hex'));

  expect({
    digestBeforeMoreInput,
    digestAfterMoreInput: hasher.hexdigest(),
    copiedDigest: copied.hexdigest(),
  }).toEqual({
    digestBeforeMoreInput: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    digestAfterMoreInput: '36bbe50ed96841d10443bcb670d6554f0a34b761be67ec9c4a8ad2c0c44ca42c',
    copiedDigest: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  });
});

test('hashlib bridge rejects algorithms Brython does not bundle', async () => {
  const bridge = await createBridgeFromBrythonRollups();

  expect(bridge.isAlgorithm('sha3_256')).toBe(false);
  expect(() => bridge.create('sha3_256')).toThrow('unsupported hash type sha3_256');
});

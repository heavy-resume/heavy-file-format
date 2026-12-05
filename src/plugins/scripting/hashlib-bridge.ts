// JavaScript side of the checked `hashlib` library (python/hashlib-shim.py).
// The hash engines are the CryptoJS rollups bundled in Brython's stdlib, served
// by `virtual:hvy-brython-crypto-js` and loaded only for programs enabling hashlib.

export const HASHLIB_ALGORITHM_NAMES = ['md5', 'sha1', 'sha224', 'sha256', 'sha384', 'sha512'] as const;
export type HashlibAlgorithmName = (typeof HASHLIB_ALGORITHM_NAMES)[number];

// CryptoJS's word array: big-endian 32-bit words plus the significant byte count.
// Hashers accept a plain object of this shape, as Brython's own hashlib passes.
interface CryptoJsWordArray {
  words: number[];
  sigBytes: number;
}

interface CryptoJsDigest {
  toString(): string;
}

interface CryptoJsHasher {
  update(message: CryptoJsWordArray): CryptoJsHasher;
  finalize(): CryptoJsDigest;
  clone(): CryptoJsHasher;
}

interface CryptoJsHasherAlgorithm {
  create(): CryptoJsHasher;
}

export type CryptoJsHasherFactories = Record<HashlibAlgorithmName, () => CryptoJsHasherAlgorithm>;

// CryptoJS reports the internal state size, not the output size (SHA-224 and
// SHA-384 truncate a larger state), so sizes come from the algorithm definitions.
const ALGORITHM_SIZES: Record<HashlibAlgorithmName, { digestSize: number; blockSize: number }> = {
  md5: { digestSize: 16, blockSize: 64 },
  sha1: { digestSize: 20, blockSize: 64 },
  sha224: { digestSize: 28, blockSize: 64 },
  sha256: { digestSize: 32, blockSize: 64 },
  sha384: { digestSize: 48, blockSize: 128 },
  sha512: { digestSize: 64, blockSize: 128 },
};

export interface HvyScriptingHasher {
  digestSize: number;
  blockSize: number;
  /** Feeds bytes given as lowercase hex. */
  update(hex: string): void;
  copy(): HvyScriptingHasher;
  hexdigest(): string;
}

export interface HvyScriptingHashlibBridge {
  isAlgorithm(name: string): boolean;
  create(name: string): HvyScriptingHasher;
}

function isHashlibAlgorithmName(name: string): name is HashlibAlgorithmName {
  return (HASHLIB_ALGORITHM_NAMES as readonly string[]).includes(name);
}

function hexToWordArray(hex: string): CryptoJsWordArray {
  if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) {
    throw new TypeError('hashlib bridge expects bytes encoded as hex.');
  }
  const sigBytes = hex.length / 2;
  const words = new Array<number>(Math.ceil(sigBytes / 4)).fill(0);
  for (let index = 0; index < sigBytes; index += 1) {
    words[index >>> 2] |= parseInt(hex.slice(index * 2, index * 2 + 2), 16) << (24 - (index % 4) * 8);
  }
  return { words, sigBytes };
}

function wrapHasher(name: HashlibAlgorithmName, hasher: CryptoJsHasher): HvyScriptingHasher {
  return {
    ...ALGORITHM_SIZES[name],
    update: (hex) => {
      hasher.update(hexToWordArray(String(hex)));
    },
    copy: () => wrapHasher(name, hasher.clone()),
    // finalize() ends a CryptoJS hasher, while Python digests may be read repeatedly.
    hexdigest: () => hasher.clone().finalize().toString(),
  };
}

export function createScriptingHashlibBridge(factories: CryptoJsHasherFactories): HvyScriptingHashlibBridge {
  const algorithms = new Map<HashlibAlgorithmName, CryptoJsHasherAlgorithm>();
  return {
    isAlgorithm: (name) => isHashlibAlgorithmName(String(name)),
    create: (rawName) => {
      const name = String(rawName);
      if (!isHashlibAlgorithmName(name)) {
        throw new Error(`unsupported hash type ${name}`);
      }
      let algorithm = algorithms.get(name);
      if (!algorithm) {
        algorithm = factories[name]();
        algorithms.set(name, algorithm);
      }
      return wrapHasher(name, algorithm.create());
    },
  };
}

let hashlibBridgePromise: Promise<HvyScriptingHashlibBridge> | null = null;

export function loadScriptingHashlibBridge(): Promise<HvyScriptingHashlibBridge> {
  hashlibBridgePromise ??= import('virtual:hvy-brython-crypto-js').then(
    ({ default: factories }) => createScriptingHashlibBridge(factories),
  );
  return hashlibBridgePromise;
}

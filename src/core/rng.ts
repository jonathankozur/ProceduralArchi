export type RngState = readonly [number, number, number, number];

export interface Rng {
  nextFloat(): number;
  nextInt(min: number, max: number): number;
  nextGaussian(mu: number, sigma: number): number;
  fork(label: string): Rng;
  getState(): RngState;
  setState(state: RngState): void;
}

// SplitMix32 for seeding
function splitmix32(a: number): () => number {
  return function () {
    a |= 0;
    a = (a + 0x9e3779b9) | 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t = t ^ (t >>> 15);
    t = Math.imul(t, 0x735a2d97);
    return (t = t ^ (t >>> 15)) >>> 0;
  };
}

function rotl(x: number, k: number): number {
  return (x << k) | (x >>> (32 - k));
}

// FNV-1a hash
function fnv1a(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function makeRng(seed: number): Rng {
  const seeder = splitmix32(seed);
  let s0 = seeder();
  let s1 = seeder();
  let s2 = seeder();
  let s3 = seeder();

  let hasNextGaussian = false;
  let nextGaussianValue = 0;

  function nextInt32(): number {
    const result = (rotl(s0 + s3, 7) + s0) >>> 0;
    const t = s1 << 9;

    s2 ^= s0;
    s3 ^= s1;
    s1 ^= s2;
    s0 ^= s3;

    s2 ^= t;
    s3 = rotl(s3, 11);

    return result;
  }

  const rng: Rng = {
    nextFloat() {
      const a = nextInt32() >>> 5;
      const b = nextInt32() >>> 6;
      return (a * 67108864.0 + b) / 9007199254740992.0;
    },
    nextInt(min: number, max: number) {
      min = Math.floor(min);
      max = Math.floor(max);
      const range = max - min + 1;
      if (range <= 0) return min;
      return Math.floor(rng.nextFloat() * range) + min;
    },
    nextGaussian(mu: number, sigma: number) {
      if (hasNextGaussian) {
        hasNextGaussian = false;
        return mu + sigma * nextGaussianValue;
      }
      let u, v, s;
      do {
        u = 2.0 * rng.nextFloat() - 1.0;
        v = 2.0 * rng.nextFloat() - 1.0;
        s = u * u + v * v;
      } while (s >= 1.0 || s === 0);
      const multiplier = Math.sqrt(-2.0 * Math.log(s) / s);
      nextGaussianValue = v * multiplier;
      hasNextGaussian = true;
      return mu + sigma * (u * multiplier);
    },
    fork(label: string) {
      const hash = fnv1a(label);
      const newSeed = (nextInt32() ^ hash) >>> 0;
      return makeRng(newSeed);
    },
    getState(): RngState {
      return [s0, s1, s2, s3];
    },
    setState(state: RngState) {
      s0 = state[0] >>> 0;
      s1 = state[1] >>> 0;
      s2 = state[2] >>> 0;
      s3 = state[3] >>> 0;
      hasNextGaussian = false;
    }
  };

  return rng;
}

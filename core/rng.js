// Seeded random numbers, so every simulation can be reproduced exactly from its seed.
// mulberry32: a small, well-tested 32-bit generator. Not for cryptography, fine for simulation.

export function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;   // uniform in [0, 1)
  };
  return {
    random: next,
    // Uniform in [lo, hi).
    uniform: (lo, hi) => lo + (hi - lo) * next(),
    // Whole number from lo to hi, both included.
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    // Standard normal (Box-Muller).
    normal: (mean = 0, sd = 1) => {
      const u = Math.max(next(), 1e-12);
      const v = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    // Exponential with the given mean.
    exponential: (mean) => -mean * Math.log(1 - next()),
    // Index drawn from a probability vector.
    categorical: (probs) => {
      let u = next();
      for (let i = 0; i < probs.length; i++) {
        u -= probs[i];
        if (u < 0) return i;
      }
      return probs.length - 1;
    },
    // A shuffled copy of an array (Fisher-Yates).
    shuffle: (arr) => {
      const out = arr.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

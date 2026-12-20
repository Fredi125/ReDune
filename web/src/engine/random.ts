/**
 * The game's two random number generators (DNCDPRG.EXE, CD v3.7), 16-bit
 * linear congruential, seeded together at start-up (@0x00C7) and not saved:
 *
 *   rand_masked @0xE3B7  seed DS:0xD824: p = seed·0xE56D; seed = (p + 1) & 0xFFFF
 *                        (the +1 only to the low word); returns
 *                        (seed >> 8 | (p >> 16 & 0xFF) << 8) & mask
 *   rand        @0xE3CC  the same with DS:0xD826 and 0xCBD1, unmasked
 *   loc_0E3DF            the same with DS:0xD828 and 0xCBD1, masked to the
 *                        next power of two over `max` and tried again
 *                        until it's at most `max` (all three seeded @0x00C7)
 */
export class GameRandom {
  constructor(
    public maskedSeed = 0,
    public seed = 0,
    public belowSeed = seed,
  ) {}

  /** rand_masked: the caller tests the result for zero (the `and` sets ZF). */
  masked(mask: number): number {
    const p = this.maskedSeed * 0xe56d;
    this.maskedSeed = (p + 1) & 0xffff;
    return (((this.maskedSeed >> 8) | ((Math.floor(p / 0x10000) & 0xff) << 8)) & mask) & 0xffff;
  }

  rand(): number {
    const p = this.seed * 0xcbd1;
    this.seed = (p + 1) & 0xffff;
    return ((this.seed >> 8) | ((Math.floor(p / 0x10000) & 0xff) << 8)) & 0xffff;
  }

  /** loc_0E3DF: 0..max (0 when max is 0). */
  upTo(max: number): number {
    max &= 0xffff;
    if (!max) return 0;
    let mask = 0xffff;
    for (let a = max; a; a >>= 1) mask = (mask << 1) & 0xffff;
    mask = ~mask & 0xffff;
    for (;;) {
      const p = this.belowSeed * 0xcbd1;
      this.belowSeed = (p + 1) & 0xffff;
      const v = ((this.belowSeed >> 8) | ((Math.floor(p / 0x10000) & 0xff) << 8)) & mask;
      if (v <= max) return v;
    }
  }
}

/** The engine's generators; the game seeds them from the clock, so do we. */
export const random = new GameRandom(Date.now() & 0xffff, (Date.now() >> 3) & 0xffff);

/** For tests: restart both generators from `seed`, as the game does (both get the same value). */
export function setSeed(seed: number): void {
  random.maskedSeed = seed & 0xffff;
  random.seed = seed & 0xffff;
  random.belowSeed = seed & 0xffff;
}

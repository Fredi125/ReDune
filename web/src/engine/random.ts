/**
 * The game's two random number generators (DNCDPRG.EXE, CD v3.7), 16-bit
 * linear congruential, seeded together at start-up (@0x00C7) and not saved:
 *
 *   rand_masked @0xE3B7  seed DS:0xD824: p = seed·0xE56D; seed = (p + 1) & 0xFFFF
 *                        (the +1 only to the low word); returns
 *                        (seed >> 8 | (p >> 16 & 0xFF) << 8) & mask
 *   rand        @0xE3CC  the same with DS:0xD826 and 0xCBD1, unmasked
 */
export class GameRandom {
  constructor(
    public maskedSeed = 0,
    public seed = 0,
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
}

/** The engine's generators; the game seeds them from the clock, so do we. */
export const random = new GameRandom(Date.now() & 0xffff, (Date.now() >> 3) & 0xffff);

/** For tests: restart both generators from `seed`, as the game does (both get the same value). */
export function setSeed(seed: number): void {
  random.maskedSeed = seed & 0xffff;
  random.seed = seed & 0xffff;
}

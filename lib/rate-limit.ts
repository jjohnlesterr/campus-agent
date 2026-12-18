// Abuse protection for the public assistant, which anyone can use without an account.
// A sliding-window limit per visitor key (the client IP), with a short burst window and a
// longer hourly window, so one visitor cannot run up AI costs. Pure: no server imports.
//
// State is kept in memory, per server instance: on serverless hosting each instance counts
// separately and counts reset on a cold start. This is a cost guard, not anti-fraud; the
// Anthropic workspace spend limit remains the hard ceiling.

export type RateWindow = { ms: number; max: number }

export const PUBLIC_ASK_WINDOWS: readonly RateWindow[] = [
  { ms: 60_000, max: 8 }, // bursts: 8 questions a minute
  { ms: 60 * 60_000, max: 60 }, // sustained: 60 questions an hour
]

const MAX_KEYS = 5_000

export type RateLimiter = {
  /** Records one attempt for `key`; true when it is over a limit (and should be refused). */
  hit(key: string, now?: number): boolean
}

export function createRateLimiter(windows: readonly RateWindow[] = PUBLIC_ASK_WINDOWS): RateLimiter {
  const longest = Math.max(...windows.map((w) => w.ms))
  const hits = new Map<string, number[]>()

  return {
    hit(key, now = Date.now()) {
      const recent = (hits.get(key) ?? []).filter((t) => now - t < longest)
      const limited = windows.some((w) => recent.filter((t) => now - t < w.ms).length >= w.max)
      // A refused attempt is not recorded, so waiting always frees the visitor again.
      if (!limited) recent.push(now)
      hits.set(key, recent)
      if (hits.size > MAX_KEYS) {
        for (const [k, v] of hits) if (v.every((t) => now - t >= longest)) hits.delete(k)
      }
      return limited
    },
  }
}

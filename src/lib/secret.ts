/**
 * What a phone says who it is with, once it's in the account: 24 Crockford base32 characters (120 random bits). It makes
 * it up itself, and the server only keeps its SHA-256.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export function newSecret(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const bytes = random(15) // 15 × 8 = 120 bits = 24 × 5
  let out = ''
  let value = 0
  let bits = 0
  for (const b of bytes) {
    value = ((value << 8) | b) & 0xfff // keep at most 12 bits: enough for the next 5-bit groups
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  return out
}

export const isSecret = (v: unknown): v is string => typeof v === 'string' && /^[0-9A-HJKMNP-TV-Z]{24}$/.test(v)

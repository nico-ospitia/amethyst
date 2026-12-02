/**
 * Backup keys: 24 Crockford base32 characters (120 random bits), shown in groups of four,
 * e.g. K7QM-3XRA-PZ9D-H2VW-T6NB-EJ4C. The cloud only stores the key's SHA-256.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const KEY_LENGTH = 24

export function generateKey(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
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

/** What a person types or pastes → bare key: any case, spaces or dashes, O for 0 and I/L for 1. */
export function normalizeKey(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
}

/** Finds the key in pasted text such as "Amethyst backup key: K7QM-3XRA-…". */
export function extractKey(text: string): string {
  const grouped = text.match(/[0-9a-z]{4}(?:[-\s]+[0-9a-z]{4}){5}/i)
  return normalizeKey(grouped ? grouped[0] : text)
}

export const isValidKey = (key: string) => key.length === KEY_LENGTH && /^[0-9A-HJKMNP-TV-Z]+$/.test(key)

export const formatKey = (key: string) => key.replace(/(.{4})(?=.)/g, '$1-')

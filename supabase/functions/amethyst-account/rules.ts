/*
 * What a username, an email and a password have to be. The app reads this file too, so both say the same; the
 * database has the username's rule as well (accounts.sql).
 */

export const USERNAME_MIN = 3
export const USERNAME_MAX = 20
/** Letters without accents, numbers and, between them, one dot, hyphen or underscore. It starts with a letter. */
const USERNAME = /^[a-z][a-z0-9]*([._-][a-z0-9]+)*$/
/** As it's typed: any case, with or without its @. */
export const cleanUsername = (v: string): string => v.trim().replace(/^@/, '').toLowerCase()
export const isUsername = (v: string): boolean => v.length >= USERNAME_MIN && v.length <= USERNAME_MAX && USERNAME.test(v)
/** It can't become one any more, whatever comes after: too short, or ending in a hyphen, isn't that yet. */
export const breaksUsername = (v: string): boolean => !/^([a-z][a-z0-9]*([._-][a-z0-9]+)*[._-]?)?$/.test(v)

export const cleanEmail = (v: string): string => v.trim().toLowerCase()
export const isEmail = (v: string): boolean => v.length <= 254 && /^[^\s@,;<>()"]+@[^\s@,;<>()"]+\.[^\s@,;<>().-]{2,}$/.test(v)

export const PASSWORD_MIN = 8
/** With letters and numbers. Past 72 bytes, what's left out wouldn't count. */
export const isPassword = (v: string): boolean =>
  [...v].length >= PASSWORD_MIN && /\p{L}/u.test(v) && /\d/.test(v) && new TextEncoder().encode(v).length <= 72

export const CODE_LENGTH = 8
export const cleanCode = (v: string): string => v.replace(/\D/g, '')

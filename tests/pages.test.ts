import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (name: string) => readFileSync(new URL(`../${name}.html`, import.meta.url), 'utf8')

describe.each(['about', 'privacy', 'terms'])('the page anybody can read without an account: %s', (name) => {
  const html = read(name)
  const [en, es] = ['en', 'es'].map((lang) => new RegExp(`<main lang="${lang}">([^]*?)</main>`).exec(html)![1])
  const count = (text: string, what: RegExp) => text.match(what)?.length ?? 0

  it('says the same in both languages', () => {
    for (const what of [/<h1>/g, /<h2>/g, /<p\b/g, /<li>/g, /<a /g]) expect(count(es, what), String(what)).toBe(count(en, what))
  })

  it('has its own drawing in each one: what is hidden paints nothing', () => {
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])
    expect(new Set(ids).size).toBe(ids.length)
    for (const text of [en, es]) for (const [, id] of text.matchAll(/url\(#([^)]+)\)/g)) expect(text).toContain(`id="${id}"`)
  })

  it('leads to the app, to the other two and to somebody who answers', () => {
    for (const to of ['./', 'about.html', 'privacy.html', 'terms.html', 'mailto:']) expect(html).toContain(`href="${to}`)
  })
})

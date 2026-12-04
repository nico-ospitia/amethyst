import { signal } from '@preact/signals'
import { ES } from './es'

export type Lang = 'en' | 'es'

/** Each language by its own name, whatever the app's language is. */
export const LANGUAGES: { value: Lang; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
]

/** The language the whole app speaks: settings.lang (state.ts keeps the two in step). */
export const uiLang = signal<Lang>('en')

/** Locale for dates and lists. Numbers keep 1,234.5 in both languages. */
export const locale = (): string => (uiLang.value === 'es' ? 'es-419' : 'en-US')

/**
 * A text in the app's language. `en` is the English text, which is also its key in the Spanish dictionary
 * (es.ts); `{name}` placeholders are filled from `vars`. Components that call it re-render when the
 * language changes, because it reads uiLang.
 */
export function tr(en: string, vars?: Record<string, string | number>): string {
  const s = uiLang.value === 'es' ? (ES[en] ?? en) : en
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s
}

/** Like tr(), for a text that needs its own translation in one place: ES['tab|Workout'] wins over ES['Workout']. */
export function trIn(context: string, en: string): string {
  return uiLang.value === 'es' ? (ES[`${context}|${en}`] ?? ES[en] ?? en) : en
}

/** Marks English text kept in a table, translated with tr() where it's shown. */
export const msg = <T extends string>(en: T): T => en

/** "Pull day, Run and Legs" / "Pull day, Run y Legs" */
export const listAnd = (items: string[]): string => new Intl.ListFormat(locale(), { type: 'conjunction' }).format(items)

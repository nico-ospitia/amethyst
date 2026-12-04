import { type Lang } from '../lib/i18n'
import { settings, updateSettings } from '../lib/state'
import { confirm, notice } from './ui'

/**
 * Switch the whole app's language, from Settings or the welcome screen. Going to Spanish asks first, in
 * Spanish (the app in English is daily English practice); going back to English congratulates, in English.
 */
export async function changeLanguage(lang: Lang) {
  if (lang === settings.value.lang) return
  if (lang === 'es') {
    const sure = await confirm('¿Seguro que quieres cambiar a español?', {
      body: 'Usar la app en inglés es una forma de practicar todos los días. Si la cambias a español, practicarás menos y te costará más alcanzar el nivel C2.',
      ok: 'Cambiar a español',
      cancel: 'Seguir en inglés',
      preferCancel: true,
    })
    if (sure) await updateSettings({ lang })
    return
  }
  await updateSettings({ lang })
  await notice('Great choice!', {
    body: "Congratulations on learning English. With the app in English, every workout is also English practice. Keep it up: you're one step closer to C2.",
    ok: 'Thanks!',
  })
}

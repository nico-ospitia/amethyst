/**
 * The emails, in the language of the app of whoever asked: the code that does for a forgotten password, or for the one that who
 * came with Google never had, and the link that says the email is theirs.
 */

export interface Letter {
  subject: string
  text: string
  html: string
}

const WORDS = {
  en: {
    hi: 'Hi @{username},',
    code: {
      subject: 'Your Amethyst code: {code}',
      what: 'Your Amethyst code is',
      how: "Type it in the app. It works for one hour. Don't give it to anybody.",
      not: "If you didn't ask for it, there's nothing to do: your account is as it was.",
    },
    link: {
      subject: 'Verify your email for Amethyst',
      what: 'Tap the button to say that this email is yours.',
      button: 'Verify my email',
      how: 'The link works for a week. You can go on using the app meanwhile.',
      not: "If you didn't make this account, ignore this email.",
    },
  },
  es: {
    hi: 'Hola, @{username}:',
    code: {
      subject: 'Tu código de Amethyst: {code}',
      what: 'Tu código de Amethyst es',
      how: 'Escríbelo en la app. Sirve durante una hora. No se lo des a nadie.',
      not: 'Si no lo pediste, no hagas nada: tu cuenta sigue como estaba.',
    },
    link: {
      subject: 'Verifica tu correo de Amethyst',
      what: 'Toca el botón para confirmar que este correo es tuyo.',
      button: 'Verificar mi correo',
      how: 'El enlace sirve durante una semana. Mientras tanto puedes seguir usando la app.',
      not: 'Si no creaste esta cuenta, ignora este correo.',
    },
  },
}
export const langOf = (lang: unknown): 'en' | 'es' => (lang === 'es' ? 'es' : 'en')

const p = (s: string, more = '') => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5;${more}">${s}</p>`
const page = (lang: string, rest: string) =>
  `<!doctype html><html lang="${lang}"><body style="margin:0;padding:32px 20px;font-family:-apple-system,'Segoe UI',Roboto,sans-serif;color:#1c1b22;background:#ffffff"><div style="max-width:420px;margin:0 auto">${rest}</div></body></html>`
const SMALL = 'color:#6b6876;font-size:14px'

/** Nothing to tap: a link would open Safari instead of the app, and what opens the links of a mail to check them would spend it. */
export function codeLetter(code: string, username: string, lang: unknown): Letter {
  const { hi, code: w } = WORDS[langOf(lang)]
  const hello = hi.replace('{username}', username)
  return {
    subject: w.subject.replace('{code}', code),
    text: `${hello}\n\n${w.what} ${code}\n\n${w.how}\n\n${w.not}\n`,
    html: page(
      langOf(lang),
      `${p(hello)}${p(w.what)}<p style="margin:0 0 20px;padding:18px;border-radius:16px;background:#f3edff;color:#5b21b6;font-size:32px;font-weight:700;letter-spacing:4px;text-align:center">${code}</p>${p(w.how)}${p(w.not, SMALL)}`,
    ),
  }
}

/** This one does have a link: wherever it's opened, all it does is say that somebody reads that mail. */
export function linkLetter(link: string, username: string, lang: unknown): Letter {
  const { hi, link: w } = WORDS[langOf(lang)]
  const hello = hi.replace('{username}', username)
  return {
    subject: w.subject,
    text: `${hello}\n\n${w.what}\n\n${w.button}: ${link}\n\n${w.how}\n\n${w.not}\n`,
    html: page(
      langOf(lang),
      `${p(hello)}${p(w.what)}<p style="margin:0 0 20px"><a href="${link}" style="display:block;padding:16px;border-radius:999px;background:#5a14a8;color:#ffffff;font-size:17px;font-weight:600;text-align:center;text-decoration:none">${w.button}</a></p>${p(w.how)}${p(w.not, SMALL)}`,
    ),
  }
}

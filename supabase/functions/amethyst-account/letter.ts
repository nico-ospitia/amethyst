/** The email with the code, for whoever forgot their password: in the language of their app. */

export interface Letter {
  subject: string
  text: string
  html: string
}

const WORDS = {
  en: {
    subject: 'Your Amethyst code: {code}',
    hi: 'Hi @{username},',
    code: 'Your code to set a new password in Amethyst is',
    how: 'Type it in the app. It works for one hour.',
    not: "If it wasn't you, there's nothing to do: your password is still the same.",
  },
  es: {
    subject: 'Tu código de Amethyst: {code}',
    hi: 'Hola, @{username}:',
    code: 'Tu código para poner una contraseña nueva en Amethyst es',
    how: 'Escríbelo en la app. Sirve durante una hora.',
    not: 'Si no fuiste tú, no hagas nada: tu contraseña sigue siendo la misma.',
  },
}

/** Nothing to tap: a link would open Safari instead of the app, and what opens the links of a mail to check them would spend it. */
export function letter(code: string, username: string, lang: unknown): Letter {
  const w = WORDS[lang === 'es' ? 'es' : 'en']
  const put = (s: string) => s.replace('{code}', code).replace('{username}', username)
  const [hi, how, not] = [put(w.hi), w.how, w.not]
  const p = (s: string, more = '') => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5;${more}">${s}</p>`
  return {
    subject: put(w.subject),
    text: `${hi}\n\n${w.code} ${code}\n\n${how}\n\n${not}\n`,
    html: `<!doctype html><html lang="${lang === 'es' ? 'es' : 'en'}"><body style="margin:0;padding:32px 20px;font-family:-apple-system,'Segoe UI',Roboto,sans-serif;color:#1c1b22;background:#ffffff"><div style="max-width:420px;margin:0 auto">${p(
      hi,
    )}${p(w.code)}<p style="margin:0 0 20px;padding:18px;border-radius:16px;background:#f3edff;color:#5b21b6;font-size:32px;font-weight:700;letter-spacing:4px;text-align:center">${code}</p>${p(
      how,
    )}${p(not, 'color:#6b6876;font-size:14px')}</div></body></html>`,
  }
}

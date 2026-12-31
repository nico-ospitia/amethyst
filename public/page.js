// Which language about.html, privacy.html, terms.html and verify.html are read in: the one in the address (#es), or the phone's.
// In the head and without waiting, so that it's settled before anything is painted.
const read = () => {
  const html = document.documentElement
  const lang = (/^#(en|es)\b/.exec(location.hash) || [])[1] || (/^es/i.test(navigator.language) ? 'es' : 'en')
  html.dataset.lang = html.lang = lang
  document.querySelectorAll('header [hreflang]').forEach((a) => (a.hreflang === lang ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')))
  // the other pages, in the same one
  document.querySelectorAll('a[href*=".html"]').forEach((a) => (a.hash = lang))
}
read()
addEventListener('DOMContentLoaded', read)
addEventListener('hashchange', read)

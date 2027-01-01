/*
 * The pictures of the crystal that grows, for opening.js to draw: they're brought and opened in a thread of their own, because the
 * page is busy loading the app. Only the next few are ready at any time: all of them at once would take a hundred megabytes.
 *
 * It doesn't draw them itself, on the page's canvas: Safari's engine crashes with that now and then.
 * tools/build_logo.py makes them, in 3D, each cut to what's in it, around the middle.
 */
{
  /** How many there are, and how many can wait for their moment. */
  const COUNT = 68
  const AHEAD = 14

  /** From the service worker or, until it begins, from what it has stored so far (see opening.js). */
  const bring = async (picture) => (self.name === 'kept' && (await caches.match(picture, { ignoreSearch: true }))) || fetch(picture)

  let next = 0
  let waiting = 0
  const more = () => {
    while (next < COUNT && waiting < AHEAD) {
      const i = next++
      waiting++
      bring(`img/opening/grow-${String(i).padStart(2, '0')}.webp`)
        .then((file) => file.blob())
        .then((blob) => createImageBitmap(blob))
        .then((picture) => postMessage([i, picture], [picture]))
    }
  }
  // how many the page has finished with, and the one that's due: the ones before it would come late
  onmessage = ({ data: [done, due] }) => {
    waiting -= done
    next = Math.max(next, due)
    more()
  }
  more()
}

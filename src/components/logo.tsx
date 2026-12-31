/** The logo, a dumbbell cut as a gem (tools/build_logo.py draws it): on its violet, as the phone shows it, or `bare`, over one that's already there. */
export function Logo({ size, bare }: { size: number; bare?: boolean }) {
  return <img class="logo" src={bare ? 'img/opening/logo.webp' : 'icons/logo-round-192.png'} width={size} height={size} alt="" draggable={false} />
}

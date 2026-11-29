/** The Amethyst mark: a cut gem, crown and pavilion facets in five purples. */
export function Gem({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" class="gem">
      <polygon points="12,25 21,12 27,25" fill="#b9a2ff" />
      <polygon points="21,12 43,12 37,25 27,25" fill="#e3d8ff" />
      <polygon points="43,12 52,25 37,25" fill="#9b7af7" />
      <polygon points="12,25 27,25 32,56" fill="#8b5cf6" />
      <polygon points="27,25 37,25 32,56" fill="#6d28d9" />
      <polygon points="37,25 52,25 32,56" fill="#4c1d95" />
    </svg>
  )
}

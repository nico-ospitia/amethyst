/**
 * A tap you can feel. Android vibrates (navigator.vibrate); an iPhone never does that for a page, but its native
 * switch ticks when it's tapped, or when its label is (iOS 18 or newer). So there's one switch out of sight, and each
 * button that should be felt has a label of it lying on top. Where there's no native switch nothing is drawn.
 */
const NATIVE = typeof HTMLInputElement !== 'undefined' && 'switch' in HTMLInputElement.prototype

/** The switch, once per page. */
export const TickSwitch = () =>
  NATIVE ? <input id="tick-switch" class="tick-switch" type="checkbox" aria-hidden="true" onFocus={(e) => e.currentTarget.blur()} {...{ switch: true }} /> : null

/**
 * Goes inside a button that has `position: relative`; the tap still reaches the button. `leaves`: the button goes away
 * with the tap, so what it does waits until the switch has had its turn (a label that's gone can't pass the tap on).
 */
export const Tick = (props: { leaves?: boolean }) =>
  NATIVE ? (
    <label
      for="tick-switch"
      class="tick"
      aria-hidden="true"
      onClick={(e) => {
        if (!props.leaves) return
        e.stopPropagation()
        const button = e.currentTarget.parentElement
        setTimeout(() => button?.click())
      }}
    />
  ) : null

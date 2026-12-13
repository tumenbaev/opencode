import { createMediaQuery } from "@solid-primitives/media"

const TOUCH = "(hover: none) and (pointer: coarse)"

// A rotated phone is wide enough for desktop tabs but too short for the desktop layout.
// Use the layout viewport, not visualViewport (which shrinks under the iPad keyboard).
// Keep max-md in layout.css in sync.
export const MOBILE = `(width < 768px) or ((width < 1024px) and (height < 500px) and ${TOUCH})`

export const createMobile = () => createMediaQuery(MOBILE)

export const createDesktop = () => createMediaQuery(`not (${MOBILE})`)

export const createTouchMobile = () => createMediaQuery(`(${MOBILE}) and ${TOUCH}`)

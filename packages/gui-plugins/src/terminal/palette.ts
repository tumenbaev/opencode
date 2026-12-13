import { ensureContrast, shift } from "@opencode/ui/theme/color"
import type { HexColor, ResolvedV2Theme } from "@opencode/ui/theme/types"
import type { ITheme } from "ghostty-web"

function resolveV2Token(tokens: ResolvedV2Theme, key: string) {
  let current = tokens[key]

  for (let i = 0; i < 8 && current; i++) {
    const value = current.trim()
    const match = /^var\(--([^)]+)\)$/.exec(value)

    if (!match) {
      if (/^#[0-9a-f]{8}$/i.test(value)) return value.slice(0, 7)

      return value
    }

    current = tokens[match[1]]
  }
}

export function isHexColor(value?: string): value is HexColor {
  return !!value && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)
}

export function terminalPalette(tokens: ResolvedV2Theme, dark: boolean, fallback: HexColor) {
  const background = resolveV2Token(tokens, "v2-background-bg-base") ?? fallback
  const canvas = isHexColor(background) ? background : fallback

  const color = (hue: string, step = dark ? 500 : 600, contrast = 4.5) => {
    const value = resolveV2Token(tokens, `v2-${hue}-${step}`)

    return ensureContrast(isHexColor(value) ? value : canvas, canvas, contrast)
  }

  // Bright ANSI colors need more contrast, not more lightness, on a light canvas.
  const bright = (base: HexColor) => shift(base, { l: dark ? 0.08 : -0.08 })
  const red = color("red")
  const green = color("green")
  const yellow = color("yellow")
  const blue = color("blue")
  const magenta = color("purple")
  const cyan = color("cyan")

  return {
    background,
    black: color("grey", 1200, 3),
    red,
    green,
    yellow,
    blue,
    magenta,
    cyan,
    white: color("grey", dark ? 300 : 600),
    brightBlack: color("grey", dark ? 600 : 800),
    brightRed: bright(red),
    brightGreen: bright(green),
    brightYellow: bright(yellow),
    brightBlue: bright(blue),
    brightMagenta: bright(magenta),
    brightCyan: bright(cyan),
    brightWhite: color("grey", 50, 3),
  } satisfies ITheme
}

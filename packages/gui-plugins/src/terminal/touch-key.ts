export type Modifier = "ctrl" | "alt"

export type TouchKey = "Esc" | "Tab" | "Left" | "Up" | "Down" | "Right"

export type TouchState =
  | { type: "hidden" }
  | { type: "ready"; modifier?: Modifier }
  | { type: "held"; data: string }

export type TouchEvent =
  | { type: "edit" | "blur" | "consume" | "release" }
  | { type: "toggle"; modifier: Modifier }
  | { type: "hold"; data: string }

export function transitionTouch(state: TouchState, event: TouchEvent): TouchState {
  if (state.type === "hidden") return event.type === "edit" ? { type: "ready" } : state

  if (event.type === "blur") return { type: "hidden" }

  if (state.type === "held") return event.type === "release" ? { type: "ready" } : state

  if (event.type === "toggle")
    return { type: "ready", modifier: state.modifier === event.modifier ? undefined : event.modifier }

  if (event.type === "consume" && state.modifier) return { type: "ready" }

  if (event.type === "hold") return { type: "held", data: event.data }

  return state
}

export const touchVisible = (state: TouchState) => state.type !== "hidden"

export const touchModifier = (state: TouchState) => (state.type === "ready" ? state.modifier : undefined)

export const touchRepeat = (state: TouchState) => (state.type === "held" ? state.data : undefined)

export function touchKey(key: TouchKey, modifier?: Modifier, applicationCursor = false): string {
  if (key === "Esc") return modifier === "alt" ? "\x1b\x1b" : "\x1b"

  if (key === "Tab") return modifier === "alt" ? "\x1b\t" : "\t"

  const final = { Up: "A", Down: "B", Right: "C", Left: "D" }[key]

  if (modifier) return `\x1b[1;${modifier === "alt" ? 3 : 5}${final}`

  return `\x1b${applicationCursor ? "O" : "["}${final}`
}

export function modifiedInput(data: string, modifier: Modifier): string {
  const code = data.codePointAt(0)

  if (code === undefined || code < 32 || (code >= 127 && code < 160)) return data

  if (data.length !== (code > 0xffff ? 2 : 1)) return data

  if (modifier === "alt") return `\x1b${data}`

  // Ctrl maps ASCII @ through _ and lowercase letters to the low five bits.
  if (data === " " || (code >= 64 && code <= 95) || (code >= 97 && code <= 122)) return String.fromCharCode(code & 31)

  if (data === "?") return "\x7f"

  return data
}

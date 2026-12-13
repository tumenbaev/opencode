import { describe, expect, test } from "bun:test"
import { modifiedInput, touchKey, touchModifier, touchRepeat, transitionTouch } from "./touch-key"

test("modifiers cancel, switch, and reset after a hold or loss of focus", () => {
  const ready = transitionTouch({ type: "hidden" }, { type: "edit" })
  const ctrl = transitionTouch(ready, { type: "toggle", modifier: "ctrl" })
  const held = transitionTouch(ctrl, { type: "hold", data: "\x1b[1;5C" })
  const blurred = transitionTouch(held, { type: "blur" })

  expect(touchModifier(transitionTouch(ctrl, { type: "toggle", modifier: "ctrl" }))).toBeUndefined()
  expect(touchModifier(transitionTouch(ctrl, { type: "toggle", modifier: "alt" }))).toBe("alt")
  expect(touchRepeat(held)).toBe("\x1b[1;5C")
  expect(transitionTouch(held, { type: "release" })).toEqual(ready)
  expect(touchRepeat(blurred)).toBeUndefined()
  expect(transitionTouch(blurred, { type: "release" })).toBe(blurred)
  expect(transitionTouch(blurred, { type: "edit" })).toEqual(ready)
})

describe("touchKey", () => {
  test("encodes Esc and Tab, including supported Alt combinations", () => {
    expect(touchKey("Esc")).toBe("\x1b")
    expect(touchKey("Tab")).toBe("\t")
    expect(touchKey("Esc", "alt")).toBe("\x1b\x1b")
    expect(touchKey("Tab", "alt")).toBe("\x1b\t")
    expect(touchKey("Esc", "ctrl")).toBe("\x1b")
    expect(touchKey("Tab", "ctrl")).toBe("\t")
  })

  test("encodes arrows in normal, application and xterm modifier modes", () => {
    for (const [key, final] of [
      ["Up", "A"],
      ["Down", "B"],
      ["Right", "C"],
      ["Left", "D"],
    ] as const) {
      expect(touchKey(key)).toBe(`\x1b[${final}`)
      expect(touchKey(key, undefined, true)).toBe(`\x1bO${final}`)

      for (const application of [false, true]) {
        expect(touchKey(key, "alt", application)).toBe(`\x1b[1;3${final}`)
        expect(touchKey(key, "ctrl", application)).toBe(`\x1b[1;5${final}`)
      }
    }
  })
})

describe("modifiedInput", () => {
  test("encodes Ctrl letters and conventional control punctuation", () => {
    for (const [input, output] of [
      ["a", "\x01"],
      ["A", "\x01"],
      ["c", "\x03"],
      ["Z", "\x1a"],
      [" ", "\x00"],
      ["@", "\x00"],
      ["[", "\x1b"],
      ["\\", "\x1c"],
      ["]", "\x1d"],
      ["^", "\x1e"],
      ["_", "\x1f"],
      ["?", "\x7f"],
    ]) {
      expect(modifiedInput(input, "ctrl")).toBe(output)
    }

    expect(modifiedInput("1", "ctrl")).toBe("1")
    expect(modifiedInput("é", "ctrl")).toBe("é")
  })

  test("prefixes a single printable character with Alt and preserves other chunks", () => {
    expect(modifiedInput("a", "alt")).toBe("\x1ba")
    expect(modifiedInput("😀", "alt")).toBe("\x1b😀")

    for (const modifier of ["ctrl", "alt"] as const) {
      for (const data of ["", "paste", "ab", "\x1b[A", "\x03", "\x7f"]) {
        expect(modifiedInput(data, modifier)).toBe(data)
      }
    }
  })
})

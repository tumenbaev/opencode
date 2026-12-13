import { expect, test } from "bun:test"
import { contrastRatio } from "@opencode/ui/theme/color"
import { terminalPalette } from "./palette"

test("ANSI colors follow theme overrides and stay legible when the canvas changes", () => {
  const tokens = {
    "v2-background-bg-base": "var(--canvas)",
    "v2-grey-50": "#ffffff",
    "v2-blue-600": "var(--link)",
    "v2-blue-500": "#99a1ee",
    "v2-yellow-600": "#f6c251",
    link: "#0074b8ff",
  }

  const light = terminalPalette({ ...tokens, canvas: "#fdf6e3" }, false, "#ffffff")
  const dark = terminalPalette({ ...tokens, canvas: "#002b36" }, true, "#000000")

  expect(light.background).toBe("#fdf6e3")
  expect(light.blue).toBe("#0074b8")
  expect(dark.blue).toBe("#99a1ee")
  expect(contrastRatio(light.yellow, "#fdf6e3")).toBeGreaterThanOrEqual(4.5)
  expect(contrastRatio(light.brightWhite, "#fdf6e3")).toBeGreaterThanOrEqual(3)
  expect(contrastRatio(light.brightBlue, "#fdf6e3")).toBeGreaterThan(contrastRatio(light.blue, "#fdf6e3"))
  expect(contrastRatio(dark.brightBlue, "#002b36")).toBeGreaterThan(contrastRatio(dark.blue, "#002b36"))
})

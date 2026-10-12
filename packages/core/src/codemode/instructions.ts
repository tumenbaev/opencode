export * as CodeModeInstructions from "./instructions.js"

import { toolExpression } from "@opencode/codemode"
import { Effect, Schema } from "effect"
import { Instructions } from "../instructions/index.js"
import { CodeModeCatalog } from "./catalog.js"

const empty =
  "No Code Mode tools are currently available. Later Code Mode catalog updates may add or remove tools. Do not call `execute` unless there is at least one available Code Mode tool."

export function render(catalog: CodeModeCatalog.Catalog) {
  if (catalog.blocks.length === 0) return empty
  return `${catalog.header}\n\n## Code Mode tools (call only inside \`execute\`)\n\n${catalog.blocks.map((block) => block.text).join("\n")}`
}

export function update(previous: CodeModeCatalog.Catalog, current: CodeModeCatalog.Catalog) {
  if (previous.blocks.length === 0 && current.blocks.length === 0) return undefined
  const replacement = `Code Mode catalog updated. This catalog replaces the previous one:\n\n${render(current)}`
  if (previous.blocks.length === 0 || current.blocks.length === 0 || previous.header !== current.header)
    return replacement
  const before = new Set(previous.blocks.map(CodeModeCatalog.key))
  const after = new Set(current.blocks.map(CodeModeCatalog.key))
  const added = current.blocks.filter((block) => !before.has(CodeModeCatalog.key(block)))
  const removed = previous.blocks.filter((block) => !after.has(CodeModeCatalog.key(block)))
  const parts = [
    "Code Mode catalog updated.",
    ...(added.length ? [`New tools are available:\n${added.map((block) => block.text).join("\n")}`] : []),
    ...(removed.length
      ? [
          `The following tools are no longer available and must not be called: ${removed
            .flatMap((block) => ("path" in block ? [toolExpression(block.path.join("."))] : []))
            .join(", ")}.`,
        ]
      : []),
  ]
  if (parts.length === 1) return undefined
  const delta = parts.join("\n\n")
  return delta.length < replacement.length ? delta : replacement
}

const key = Instructions.Key.make("core/codemode")
const codec = Schema.toCodecJson(CodeModeCatalog.Catalog)

export const make = (inventory?: CodeModeCatalog.Inventory): Instructions.List =>
  Instructions.make({
    key,
    codec,
    read: Effect.succeed(inventory === undefined ? Instructions.removed : CodeModeCatalog.build(inventory)),
    render: {
      initial: render,
      changed: update,
      removed: () =>
        "The `execute` tool is no longer available. Permitted tools are now available as direct tool calls.",
    },
  })

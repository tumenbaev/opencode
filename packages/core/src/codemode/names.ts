export * as CodeModeNames from "./names.js"

import { toolExpression } from "@opencode/codemode"
import { Effect, Schema } from "effect"
import { Instructions } from "../instructions/index.js"
import { CodeModeCatalog } from "./catalog.js"
import { CodeModeInstructions } from "./instructions.js"

/** Short signatures for the tools full Code Mode uses most, so they need no `describe` call first. */
const signatures: Partial<Record<string, string>> = {
  read: "read({ path, offset?, limit? }) // `next` starts the following page",
  shell: "shell({ command, workdir?, timeout?, persistent? }) // returns { output, exitCode }",
  websearch: "websearch({ query })",
}

/**
 * Fork: lists Code Mode tools by name, in place of `CodeModeInstructions`. The native `describe` tool returns a
 * tool's description and signature. Stored in upstream's catalog format, so a stored upstream catalog is replaced.
 */
const header = `# Code Mode

The tools listed below cannot be called directly: they only work as JavaScript inside the \`execute\` tool. Every other tool you have is a normal tool call: call it directly, never inside \`execute\`.

To obtain a tool’s full description and callable signature, call the native \`describe\` tool with its exact canonical name.

The catalog is complete. Do not guess tool names.`

const catalog = Schema.decodeUnknownSync(CodeModeCatalog.Catalog)

export function build(inventory: CodeModeCatalog.Inventory): CodeModeCatalog.Catalog {
  const paths = (
    entries: CodeModeCatalog.Inventory["tools"],
    parent: ReadonlyArray<string>,
  ): ReadonlyArray<ReadonlyArray<string>> =>
    entries.flatMap((entry) => {
      const path = [...parent, entry.name]
      return entry.type === "tool" ? [path] : paths(entry.tools, path)
    })
  return catalog({
    header,
    blocks: paths(inventory.tools, [])
      .map((path) => {
        const name = path.join(".")
        return { _tag: "tool", path, text: `- ${signatures[name] ?? name}` }
      })
      .toSorted((a, b) => (a.text < b.text ? -1 : a.text > b.text ? 1 : 0)),
  })
}

export function render(catalog: CodeModeCatalog.Catalog) {
  if (catalog.blocks.length === 0) return CodeModeInstructions.render(catalog)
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
  const removed = previous.blocks.flatMap((block) =>
    "path" in block && !after.has(CodeModeCatalog.key(block)) ? [toolExpression(block.path.join("."))] : [],
  )
  if (added.length === 0 && removed.length === 0) return undefined
  const delta = [
    "Code Mode catalog updated.",
    ...(added.length ? [`New tools are available:\n${added.map((block) => block.text).join("\n")}`] : []),
    ...(removed.length
      ? [`The following tools are no longer available and must not be called: ${removed.join(", ")}.`]
      : []),
  ].join("\n\n")
  return delta.length < replacement.length ? delta : replacement
}

export const make = (inventory?: CodeModeCatalog.Inventory): Instructions.List =>
  Instructions.make({
    key: Instructions.Key.make("core/codemode"),
    codec: Schema.toCodecJson(CodeModeCatalog.Catalog),
    read: Effect.succeed(inventory === undefined ? Instructions.removed : build(inventory)),
    render: {
      initial: render,
      changed: update,
      removed: () =>
        "The `execute` tool is no longer available. Permitted tools are now available as direct tool calls.",
    },
  })

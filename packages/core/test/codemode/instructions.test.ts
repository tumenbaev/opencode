import { describe, expect } from "bun:test"
import { CodeModeCatalog } from "@opencode/core/codemode/catalog"
import { CodeModeAgents } from "@opencode/core/codemode/agents"
import { CodeModeInstructions } from "@opencode/core/codemode/instructions"
import { Effect } from "effect"
import { it } from "../lib/effect"
import { readInitial, readUpdate } from "../lib/instructions"

const echo: CodeModeCatalog.Tool = {
  type: "tool",
  name: "echo",
  description: "Echo text",
  signature: "tools.notes.echo({ text: string }): Promise<string>",
}
const notes: CodeModeCatalog.Namespace = { type: "namespace", name: "notes", tools: [echo] }
const orders: CodeModeCatalog.Namespace = {
  type: "namespace",
  name: "orders",
  tools: [{ ...echo, name: "lookup" }],
}

describe("CodeModeInstructions", () => {
  it.effect("restates the catalog when continuing a legacy fork snapshot", () =>
    Effect.gen(function* () {
      const previous = {
        values: {
          "core/codemode": {
            total: 1,
            shown: 1,
            namespaces: [{ name: "notes", count: 1, entries: [{ path: "notes.echo", line: "- notes.echo" }] }],
          },
        },
      }
      const updated = yield* readUpdate(CodeModeInstructions.make({ tools: [notes, orders] }), previous)
      expect(updated.changed).toBe(true)
      expect(updated.text).toContain("The catalog is complete.")
      expect(updated.text).toContain("- notes.echo\n- orders.lookup")
      expect(updated.text).not.toContain(echo.signature)
      expect((yield* readUpdate(CodeModeInstructions.make({ tools: [notes, orders] }), updated)).changed).toBe(false)
    }),
  )

  it.effect("handles empty catalogs, updates, and removal", () =>
    Effect.gen(function* () {
      const empty = yield* readInitial(CodeModeInstructions.make({ tools: [] }))
      expect(empty.text).toContain("No Code Mode tools are currently available")
      expect(empty.text).toContain("Do not call `execute` unless there is at least one available Code Mode tool.")
      const added = yield* readUpdate(CodeModeInstructions.make({ tools: [notes] }), empty)
      expect(added.text).toContain("This catalog replaces the previous one")
      expect(added.text).toContain("- notes.echo")
      const removed = yield* readUpdate(CodeModeInstructions.make(), added)
      expect(removed.text).toContain("Permitted tools are now available as direct tool calls.")
    }),
  )

  it.effect("says agent() is gone when the guide drops to llm() only", () =>
    Effect.gen(function* () {
      const full = yield* readInitial(CodeModeAgents.instructions(true, true))
      const dropped = yield* readUpdate(CodeModeAgents.instructions(true, false), full)
      expect(dropped.text).toStartWith(
        "agent() and agent.start() are no longer available in Code Mode scripts; llm() still is.\n\n## llm() in Code Mode",
      )
      const removed = yield* readUpdate(CodeModeAgents.instructions(false, true), full)
      expect((yield* readUpdate(CodeModeAgents.instructions(true, false), removed)).text).toStartWith("## llm() in Code Mode")
    }),
  )
})

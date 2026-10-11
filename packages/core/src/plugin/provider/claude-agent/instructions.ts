export * as ClaudeInstructions from "./instructions.js"

import type { SystemPart } from "@opencode/ai/effect"
import type { Context } from "@opencode/plugin/effect/plugin"
import { Effect, Option, Schema } from "effect"
import { ClaudeProvider } from "./provider.js"

const KINDS = ["context", "generate", "compaction"] as const

const InstructionsMetadata = Schema.Struct({
  experimental: Schema.Struct({
    instructions: Schema.Array(Schema.Struct({ key: Schema.String, text: Schema.String })),
  }),
})

// Claude Code writes its own date and environment, so OpenCode's would repeat them.
const SUPPLIED_BY_CLAUDE = new Set(["core/date", "core/environment"])

export const register = Effect.fn("ClaudeInstructions.register")(function* (ctx: Context) {
  yield* Effect.forEach(
    KINDS,
    (kind) =>
      ctx.session.hook(
        kind,
        (event) =>
          Effect.sync(() => {
            event.system = event.system.map(withoutClaudeContext)
          }),
        { providerID: ClaudeProvider.ID },
      ),
    { discard: true },
  )
})

function withoutClaudeContext(part: SystemPart): SystemPart {
  const metadata = Schema.decodeUnknownOption(InstructionsMetadata)(part.metadata)
  if (Option.isNone(metadata)) return part
  const text = metadata.value.experimental.instructions
    .filter((source) => !SUPPLIED_BY_CLAUDE.has(source.key))
    .map((source) => source.text)
    .join("\n\n")
  return { ...part, text }
}

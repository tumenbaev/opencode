import type { Model } from "@opencode/schema/model"

const fullCodeModeHidden = ["glob", "grep"] as const
// Built-ins that always register Code Mode metadata; requests without full Code Mode keep them direct.
const fullCodeModeDirect = ["edit", "patch", "read", "shell", "websearch", "write"]

export interface ModelTools {
  readonly hidden: Set<string>
  readonly direct: Set<string>
}

export function modelTools(input: {
  readonly model?: Model.Info
  readonly websearch: boolean
  readonly fullCodeMode: boolean
  /** A /btw side thread, the only place handoff works. */
  readonly side?: boolean
}): ModelTools {
  const hidden = new Set<string>()
  if (!input.side) hidden.add("handoff")
  if (!input.websearch) hidden.add("websearch")
  // Code Mode programs search through shell, so these tools only add noise.
  if (input.fullCodeMode) for (const name of fullCodeModeHidden) hidden.add(name)

  if (input.model) for (const name of ["edit", "write"]) hidden.add(name)

  // Fork: patch stays direct in full Code Mode, so its text needs no JavaScript escaping and GPT keeps the grammar.
  return { hidden, direct: new Set(input.fullCodeMode ? ["patch"] : fullCodeModeDirect) }
}

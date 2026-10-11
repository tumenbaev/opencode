export * as ClaudeSystemPrompt from "./system-prompt.js"

import type { Options } from "@anthropic-ai/claude-agent-sdk"
import type { LanguageModelV3Prompt } from "@ai-sdk/provider"

export const AGENT_OPTION = "claudeCodeAgent"
export const INSTRUCTIONS_OPTION = "claudeCodeInstructions"

// Fork: OpenCode's own prompt replaces Claude Code's preset. `instructions` already starts with the agent's role.
export function make(_role?: string, instructions?: string) {
  // Agent changes must take effect when a process resumes the same native session.
  return { type: "custom", prompt: instructions ?? "", snapshot: false } satisfies Options["systemPrompt"]
}

export function utility(prompt: LanguageModelV3Prompt) {
  const blocks = prompt.filter((message) => message.role === "system").map((message) => message.content)
  return blocks.join("\n\n")
}

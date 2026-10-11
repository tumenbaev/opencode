export * as ClaudeSystemPrompt from "./system-prompt.js"

import type { Options } from "@anthropic-ai/claude-agent-sdk"
import type { LanguageModelV3Prompt } from "@ai-sdk/provider"

export function make(prompt: LanguageModelV3Prompt) {
  // Agent changes must take effect when a process resumes the same native session.
  return { type: "custom", prompt: text(prompt), snapshot: false } satisfies Options["systemPrompt"]
}

export function utility(prompt: LanguageModelV3Prompt) {
  return text(prompt) || "You are a text generation helper. Return only the requested output."
}

function text(prompt: LanguageModelV3Prompt) {
  return prompt
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n")
}

import { describe, expect, test } from "bun:test"
import { Effect, Schema } from "effect"
import { CodeMode, Tool } from "../src/index.js"

const input = Schema.Struct({
  command: Schema.String.annotate({ description: "Command to run" }),
  workdir: Schema.optionalKey(Schema.String.annotate({ description: "Working directory" })),
  count: Schema.optionalKey(Schema.Number),
})
const config = { description: "Run", primary: "command", input, output: input }
const ordinary = Tool.make({ ...config, execute: Effect.succeed })

describe("positional primary tools", () => {
  test("catalog and search expose the primary and described options", async () => {
    const runtime = CodeMode.make({ tools: { run: ordinary } })
    const signature = [
      "tools.run(/** Command to run */ command: string, options?: {",
      "  /** Working directory */",
      "  workdir?: string,",
      "  count?: number,",
      "}): Promise<{",
      "  /** Command to run */",
      "  command: string,",
      "  /** Working directory */",
      "  workdir?: string,",
      "  count?: number,",
      "}>",
    ].join("\n")
    expect(runtime.catalog[0]?.signature).toBe(signature)
    const result = await Effect.runPromise(runtime.execute('return search("tools.run")'))
    expect(result.ok && result.value).toMatchObject({ items: [{ signature }] })
  })

  test("renders required options and their documentation", () => {
    const tool = Tool.make({
      description: "Run",
      primary: "command",
      input: Schema.Struct({
        command: Schema.String,
        workdir: Schema.String.annotate({ description: "Working directory" }),
      }),
      execute: Effect.succeed,
    })
    expect(CodeMode.make({ tools: { run: tool } }).catalog[0]?.signature).toContain(
      "command: string, options: {\n  /** Working directory */\n  workdir: string,\n}",
    )
  })

  test("normalizes and validates positional arguments for ordinary, idempotent and durable tools", async () => {
    const idempotent = Tool.make({
      ...config,
      execute: Tool.idempotent((value: typeof input.Type) => Effect.succeed(value)),
    })
    const durable = Tool.make({
      ...config,
      execute: Tool.durable({
        start: (value: typeof input.Type) => Effect.succeed(value),
        wait: (value) => Effect.succeed(value),
        cancel: () => Effect.void,
      }),
    })
    for (const tool of [ordinary, idempotent, durable]) {
      const runtime = CodeMode.make({ tools: { run: tool } })
      for (const [args, value] of [
        ['"pwd"', { command: "pwd" }],
        ['"pwd", { workdir: "/tmp", count: 2 }', { command: "pwd", workdir: "/tmp", count: 2 }],
      ] as const) {
        expect(await Effect.runPromise(runtime.execute(`return await tools.run(${args})`))).toMatchObject({
          ok: true,
          value,
        })
      }
      for (const args of [
        "",
        '{ command: "pwd" }',
        '"pwd", null',
        '"pwd", []',
        '"pwd", { workdir: 2 }',
        '"pwd", { command: "override" }',
        '"pwd", {}, {}',
      ]) {
        expect(await Effect.runPromise(runtime.execute(`return await tools.run(${args})`))).toMatchObject({
          ok: false,
          error: { kind: "InvalidToolInput" },
        })
      }
    }
  })
})

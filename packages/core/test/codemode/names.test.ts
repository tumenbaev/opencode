import { describe, expect, test } from "bun:test"
import { CodeModeCatalog } from "@opencode/core/codemode/catalog"
import { CodeModeNames } from "@opencode/core/codemode/names"
import { Schema } from "effect"

const tool = (name: string, pinned = false): CodeModeCatalog.Tool => ({
  type: "tool",
  name,
  description: "hidden description",
  get signature(): string {
    throw new Error("signature should not be read")
  },
  pinned,
})
const build = (tools: CodeModeCatalog.Inventory["tools"]) => CodeModeNames.build({ tools })
const decode = Schema.decodeUnknownSync(Schema.toCodecJson(CodeModeCatalog.Catalog))

describe("Code Mode names", () => {
  test("lists all names in order without accessing signatures, even for nested or pinned tools", () => {
    const catalog = build([
      tool("z", true),
      { type: "namespace", name: "a", description: "hidden", tools: [tool("tool-name"), tool("first", true)] },
      tool("middle"),
    ])
    expect(catalog.blocks.map((block) => block.text)).toEqual(["- a.first", "- a.tool-name", "- middle", "- z"])
    const text = CodeModeNames.render(catalog)
    expect(text).toContain("native `describe`")
    expect(text).not.toContain("hidden")
    expect(text).not.toContain("search(")
  })

  test("gives the common built-in tools a short signature, but not namespaced ones of the same name", () => {
    const catalog = build([
      tool("read", true),
      tool("shell", true),
      { type: "namespace", name: "notes", tools: [tool("read")] },
    ])
    expect(catalog.blocks.map((block) => block.text)).toEqual([
      "- notes.read",
      "- read({ path, offset?, limit? }) // `next` starts the following page",
      "- shell({ command, workdir?, timeout?, persistent? }) // returns { output, exitCode }",
    ])
  })

  test("lists every name in large inventories", () => {
    const tools = Array.from({ length: 10_000 }, (_, index) => tool(`bulk.tool${index}`))
    expect(build(tools).blocks).toHaveLength(tools.length)
  })

  test("reports additions and exact removed expressions", () => {
    const stable = Array.from({ length: 100 }, (_, index) => tool(`stable.tool${index}`))
    const before = build([...stable, tool("context7.resolve-library-id")])
    const after = build([...stable, tool("notes.echo"), tool("notes.list")])
    const text = CodeModeNames.update(before, after)!
    expect(text).toContain("- notes.echo\n- notes.list")
    expect(text).toContain('tools.context7["resolve-library-id"]')
  })

  test("does not update for reordering, pinning or hidden details", () => {
    expect(CodeModeNames.update(build([tool("a"), tool("b")]), build([tool("b", true), tool("a")]))).toBeUndefined()
  })

  test("replaces legacy and prior block snapshots", () => {
    const current = build([tool("notes.echo"), tool("notes.list")])
    const legacy = decode({
      total: 2,
      namespaces: [{ name: "notes", tools: ["notes.echo", "notes.list"], entries: [] }],
    })
    const oldBlocks = decode({ header: "old", blocks: [{ _tag: "namespace", path: ["notes"], text: "- notes" }] })
    for (const previous of [legacy, oldBlocks]) {
      const text = CodeModeNames.update(previous, current)!
      expect(text).toContain("This catalog replaces the previous one")
      expect(text).toContain("- notes.echo\n- notes.list")
    }
  })
})

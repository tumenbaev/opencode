export * as CodeModeCatalog from "./catalog.js"

import { Schema, SchemaGetter } from "effect"

export type Tool = {
  readonly type: "tool"
  readonly name: string
  readonly description: string
  readonly signature: string
  readonly pinned?: boolean
  readonly order?: number
}

export type Namespace = {
  readonly type: "namespace"
  readonly name: string
  readonly description?: string
  readonly tools: ReadonlyArray<Tool | Namespace>
}

export type Inventory = { readonly tools: ReadonlyArray<Tool | Namespace> }

const Path = Schema.Array(Schema.String)
const Block = Schema.Union([
  Schema.TaggedStruct("tool", { path: Path, text: Schema.String }),
  Schema.TaggedStruct("namespace", { path: Path, text: Schema.String }),
  Schema.TaggedStruct("unlisted", { path: Path, text: Schema.String }),
  Schema.TaggedStruct("other", { text: Schema.String }),
  Schema.TaggedStruct("more", { text: Schema.String }),
])
export type Block = typeof Block.Type

const Rendered = Schema.Struct({ header: Schema.String, blocks: Schema.Array(Block) }).pipe(
  Schema.brand("CodeModeCatalog.Catalog"),
)
export type Catalog = typeof Rendered.Type

export const key = (block: Block) =>
  block._tag === "other" || block._tag === "more"
    ? block._tag
    : `${block._tag === "unlisted" ? "tool" : block._tag}:${block.path.join(".")}`

// prettier-ignore
export const header = `# Code Mode

The tools listed below cannot be called directly: they only work as JavaScript inside the \`execute\` tool. Every other tool you have is a normal tool call: call it directly, never inside \`execute\`.

To obtain a tool’s full description and callable signature, call the native \`describe\` tool with its exact canonical name.

The catalog is complete. Do not guess tool names.`

export function build(inventory: Inventory): Catalog {
  const flatten = (entries: Inventory["tools"], parent: ReadonlyArray<string>): ReadonlyArray<Block> =>
    entries.flatMap((entry) => {
      const path = [...parent, entry.name]
      return entry.type === "tool"
        ? [{ _tag: "tool" as const, path, text: `- ${path.join(".")}` }]
        : flatten(entry.tools, path)
    })
  return Rendered.make({
    header,
    blocks: flatten(inventory.tools, []).toSorted((a, b) => (a.text < b.text ? -1 : a.text > b.text ? 1 : 0)),
  })
}

// Both older upstream catalogs and fork snapshots precede block storage. Their visible listings may be incomplete,
// so retain an old header and force a full replacement instead of treating their inventory as already shown.
const LegacyNamespace = Schema.Struct({
  name: Schema.String,
  tools: Schema.optionalKey(Schema.Array(Schema.String)),
  entries: Schema.Array(Schema.Struct({ path: Schema.String, line: Schema.String })),
})
const Legacy = Schema.Struct({ total: Schema.Number, namespaces: Schema.Array(LegacyNamespace) })

export const Catalog = Schema.Union([
  Rendered,
  Legacy.pipe(
    Schema.decodeTo(Schema.toType(Rendered), {
      decode: SchemaGetter.transform((legacy) =>
        Rendered.make({
          header: "legacy Code Mode catalog",
          blocks: legacy.namespaces.flatMap((namespace) =>
            namespace.entries.map((entry) => ({ _tag: "tool" as const, path: entry.path.split("."), text: entry.line })),
          ),
        }),
      ),
      encode: SchemaGetter.forbidden(() => "Legacy Code Mode catalogs are read-only"),
    }),
  ),
])

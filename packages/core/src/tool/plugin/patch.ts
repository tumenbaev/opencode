export * as PatchTool from "./patch.js"

import type { Context } from "@opencode/plugin/effect/plugin"
import { ToolFailure } from "@opencode/ai/effect"
import { FileDiff } from "@opencode/schema/file-diff"
import { Effect, Schema } from "effect"
import { Bom } from "@opencode/util/bom"
import { toolFailure } from "../runtime.js"
import { Environment } from "../../environment/index.js"
import { Formatter } from "../../formatter.js"
import { FileMutation } from "../../file-mutation.js"
import { FileWrite } from "../../file-write.js"
import { FileAccess } from "../../file-access.js"
import { Patch } from "@opencode/util/patch"
import { Permission } from "../../permission.js"
import DESCRIPTION from "../patch.txt"
import GRAMMAR from "../patch-grammar.txt"
import { fileDiff } from "./file-diff.js"

export const name = "patch"

export const Input = Schema.Struct({
  patchText: Schema.String.annotate({
    description: "The full patch text describing add, update, and delete operations",
  }),
  workdir: Schema.optionalKey(Schema.String).annotate({
    description:
      "Base for relative paths, including moves. For another repository, set this to its absolute path. Defaults to the session workdir.",
  }),
})

export const Output = Schema.Record(Schema.String, Schema.Never)

type Prepared =
  | (Extract<Patch.Hunk, { readonly type: "add" }> & {
      readonly target: FileAccess.Target
      readonly content: string
      /** Add overwrites an existing target, so approval and results must show it as modified. */
      readonly existed: boolean
      readonly before: string
      readonly after: string
    })
  | (Extract<Patch.Hunk, { readonly type: "delete" }> & {
      readonly target: FileAccess.Target
      readonly before: string
      readonly after: string
    })
  | (Extract<Patch.Hunk, { readonly type: "update" }> & {
      readonly target: FileAccess.Target
      readonly content: string
      readonly before: string
      readonly after: string
      readonly moveTarget?: FileAccess.Target
    })

export const Plugin = {
  id: "opencode.tool.patch",
  effect: Effect.fn("PatchTool.Plugin")(function* (ctx: Context) {
    const access = yield* FileAccess.Service
    const fileMutation = yield* FileMutation.Service
    const formatter = yield* Formatter.Service
    const permission = yield* Permission.Service

    yield* ctx.tool
      .transform((editor) =>
        editor.add({
          name,
          options: {
            codemode: {
              pinned: true,
              description:
                "Apply multi-file edits inside `*** Begin Patch` ... `*** End Patch`. Start each operation with `*** Add File: <path>` (every content line prefixed with `+`), `*** Delete File: <path>`, or `*** Update File: <path>` (optional `*** Move to: <path>`, then `@@ [context]` hunks with space/`-`/`+` line prefixes).",
            },
            permission: "edit",
          },
          description: DESCRIPTION,
          input: Input,
          freeform: { type: "lark", grammar: GRAMMAR, field: "patchText" },
          output: Output,
          execute: (input, context) => {
            const completed: string[] = []
            // Hunks that did not match. Everything else still applies, and the call fails with these at the end.
            const failures: string[] = []
            const hunkFailure = () => `Some hunks failed to apply:\n\n${failures.join("\n\n")}`
            const fail = (operation: string, error: unknown) => {
              return new ToolFailure({
                message: `${operation}: ${errorMessage(error)}${completed.length ? `. Completed before failure: ${completed.join(", ")}` : ""}${failures.length ? `\n\n${hunkFailure()}` : ""}`,
              })
            }
            const apply = Effect.fnUntraced(function* (
              hunks: ReadonlyArray<Patch.Hunk>,
              approved: ReadonlyMap<string, FileAccess.Target>,
            ) {
              const prepared: Prepared[] = []
              const updates = new Map<string, { target: FileAccess.Target; content: string | null }>()
              const resolveTarget = Effect.fnUntraced(function* (value: string) {
                const known = approved.get(value)
                if (known) return known
                const target = yield* access.resolve({ path: value, kind: "file" })
                if (!target.externalDirectory) return target
                yield* access.authorizeExternal([target], context, {
                  filepath: target.absolute,
                  parentDir: target.externalDirectory.directory,
                })
                return target
              })
              for (const hunk of hunks) {
                yield* Effect.gen(function* () {
                  const target = yield* resolveTarget(hunk.path)
                  const file = FileAccess.key(target)
                  if (hunk.type === "add") {
                    const previous = updates.get(file)
                    const existing =
                      previous !== undefined
                        ? previous.content === null
                          ? undefined
                          : Bom.split(previous.content).text
                        : (yield* FileMutation.readOptionalText(target.environment.files, target.absolute).pipe(
                            Effect.mapError(
                              (error) =>
                                new ToolFailure({
                                  message: `patch verification failed: Failed to read ${target.resource}: ${errorMessage(error)}`,
                                }),
                            ),
                          ))?.text
                    prepared.push({
                      ...hunk,
                      target,
                      content: hunk.contents,
                      existed: existing !== undefined,
                      before: existing ?? "",
                      after: Bom.split(hunk.contents).text,
                    })
                    updates.set(file, { target, content: hunk.contents })
                    return
                  }
                  if (hunk.type === "delete") {
                    const previous = updates.get(file)?.content
                    if (previous === null) {
                      return yield* new ToolFailure({
                        message: `patch verification failed: Failed to delete ${target.resource}: file does not exist`,
                      })
                    }
                    const before =
                      previous !== undefined
                        ? Bom.split(previous).text
                        : (yield* FileMutation.readText(target.environment.files, target.absolute).pipe(
                            Effect.mapError(
                              (error) =>
                                new ToolFailure({
                                  message: `patch verification failed: Failed to delete ${target.resource}: ${errorMessage(error)}`,
                                }),
                            ),
                          )).text
                    prepared.push({ ...hunk, target, before, after: "" })
                    updates.set(file, { target, content: null })
                    return
                  }
                  const previous = updates.get(file)?.content
                  if (previous === null) {
                    return yield* new ToolFailure({
                      message: `patch verification failed: Failed to read file to update ${target.absolute}: file does not exist`,
                    })
                  }
                  const original =
                    previous ??
                    (yield* Effect.gen(function* () {
                      const content = yield* FileMutation.readEditableText(
                        target.environment.files,
                        target.absolute,
                      ).pipe(
                        Effect.mapError(
                          (error) =>
                            new ToolFailure({
                              message: `patch verification failed: Failed to read file to update ${target.absolute}: ${errorMessage(error)}`,
                            }),
                        ),
                      )
                      return Bom.join(content.text, content.bom)
                    }))
                  const before = Bom.split(original).text
                  const errors: string[] = []
                  const update = yield* Effect.try({
                    // The file moves even when its hunks fail, so errors name the path to retry them at.
                    try: () => Patch.derive(hunk.movePath ?? hunk.path, hunk.chunks, original, errors),
                    catch: (error) => new ToolFailure({ message: `patch verification failed: ${errorMessage(error)}` }),
                  })
                  failures.push(...errors)
                  const move = hunk.movePath ? yield* resolveTarget(hunk.movePath) : undefined
                  const moveTarget = move && FileAccess.key(move) !== file ? move : undefined
                  if (!moveTarget && errors.length > 0 && errors.length === hunk.chunks.length) return
                  const next = Patch.joinBom(update.content, update.bom)
                  prepared.push({
                    ...hunk,
                    target,
                    content: next,
                    before,
                    after: update.content,
                    moveTarget,
                  })
                  if (moveTarget) {
                    updates.set(file, { target, content: null })
                    updates.set(FileAccess.key(moveTarget), { target: moveTarget, content: next })
                  } else {
                    updates.set(file, { target, content: next })
                  }
                }).pipe(Effect.mapError(toolFailure(`Unable to prepare patch at ${hunk.path}`)))
              }
              if (prepared.length === 0)
                return yield* new ToolFailure({ message: `patch verification failed: ${failures.join("\n\n")}` })

              const patchFiles = prepared.map((change) => patchFile(change))
              const targets = prepared.flatMap((change) => [
                change.target,
                ...(change.type === "update" && change.moveTarget ? [change.moveTarget] : []),
              ])
              yield* FileWrite.authorize(permission, targets, context, {
                filepath: targets.map((target) => target.resource).join(", "),
                diff: patchFiles.map((file) => `${file.patch}\n`).join(""),
                files: patchFiles,
              })

              yield* Effect.forEach(
                prepared,
                (change) =>
                  Effect.gen(function* () {
                    const moveTarget = change.type === "update" ? change.moveTarget : undefined
                    const target = moveTarget ?? change.target
                    // On macOS and Windows a move that only changes case targets the same file, so the new name already
                    // exists, and writing it then removing the old one would delete the file. Such a move writes in
                    // place and renames. Symlinks keep the write-and-remove path, which leaves their target alone.
                    // The same path in another environment is another file, so a move there is never a rename.
                    const recased =
                      moveTarget !== undefined &&
                      moveTarget.environment.id === change.target.environment.id &&
                      moveTarget.absolute.toLowerCase() === change.target.absolute.toLowerCase() &&
                      (yield* change.target.environment.files.stat(change.target.absolute).pipe(
                        Effect.map((info) => info.type === "file"),
                        Effect.orElseSucceed(() => false),
                      )) &&
                      (yield* moveTarget.environment.files.stat(moveTarget.absolute).pipe(
                        Effect.as(true),
                        Effect.orElseSucceed(() => false),
                      ))
                    if (change.type === "delete")
                      yield* change.target.environment.files
                        .remove(change.target.absolute)
                        .pipe(Effect.mapError((error) => fail(`Failed to delete ${change.target.resource}`, error)))
                    if (change.type !== "delete") {
                      const written = recased ? change.target : target
                      yield* written.environment.files
                        .write(written.absolute, new TextEncoder().encode(change.content))
                        .pipe(Effect.mapError((error) => fail(`Failed to write ${target.resource}`, error)))
                    }
                    if (moveTarget && recased)
                      yield* change.target.environment.files
                        .move(change.target.absolute, moveTarget.absolute)
                        .pipe(Effect.mapError((error) => fail(`Failed to rename ${change.target.resource}`, error)))
                    if (moveTarget && !recased)
                      yield* change.target.environment.files
                        .remove(change.target.absolute)
                        .pipe(
                          Effect.mapError((error) =>
                            fail(`Wrote ${moveTarget.resource} but failed to remove ${change.target.resource}`, error),
                          ),
                        )
                    completed.push(target.resource)
                  }),
                { discard: true },
              )
              const formatted = new Map<string, string>()
              yield* Effect.forEach(
                [...updates.values()].flatMap((update) => (update.content === null ? [] : [update.target])),
                (target) =>
                  Effect.gen(function* () {
                    const current = yield* FileMutation.readText(target.environment.files, target.absolute).pipe(
                      Effect.mapError((error) => fail(`Failed to read ${target.absolute}`, error)),
                    )
                    formatted.set(
                      FileAccess.key(target),
                      (yield* FileWrite.format(formatter, target, current.bom).pipe(
                        Effect.mapError((error) => fail(`Failed to sync ${target.absolute}`, error)),
                      )) ?? current.text,
                    )
                  }),
                { discard: true },
              )
              const files = prepared.map((change) => {
                if (change.type === "delete") return patchFile(change)
                const target = change.type === "update" && change.moveTarget ? change.moveTarget : change.target
                return patchFile(change, formatted.get(FileAccess.key(target)))
              })
              if (failures.length > 0)
                return yield* new ToolFailure({
                  message: hunkFailure(),
                  metadata: { files },
                })
              return {
                // The multi-file patch contract intentionally leaves structured output empty.
                output: {},
                content: [
                  "Success. Updated the following files:",
                  ...files.map(
                    (file) => `${file.status === "added" ? "A" : file.status === "deleted" ? "D" : "M"} ${file.file}`,
                  ),
                ].join("\n"),
                metadata: { files },
              }
            })
            return Effect.gen(function* () {
              if (!input.patchText) return yield* new ToolFailure({ message: "patchText is required" })
              const hunks = yield* Effect.fromResult(Patch.parse(input.patchText)).pipe(
                Effect.mapError((error) => new ToolFailure({ message: `patch verification failed: ${error.message}` })),
              )
              if (hunks.length === 0) return yield* new ToolFailure({ message: "patch rejected: empty patch" })
              const paths = hunks.flatMap((hunk) => [
                hunk.path,
                ...(hunk.type === "update" && hunk.movePath ? [hunk.movePath] : []),
              ])
              const approved = new Map<string, FileAccess.Target>()
              if (input.workdir !== undefined) {
                if (!input.workdir.trim())
                  return yield* new ToolFailure({ message: "Working directory path must not be empty." })
                const workdir = yield* access.resolve({ path: input.workdir, kind: "directory" })
                // Approve, lock and edit the same targets, including moves outside the workdir.
                for (const path of new Set(paths))
                  approved.set(path, yield* access.resolve({ path, workdir, kind: "file" }))
                yield* access.authorizeExternal([workdir, ...approved.values()], context, {
                  filepath: workdir.absolute,
                })
                const type = yield* Environment.typeFollowing(workdir.environment.files, workdir.absolute).pipe(
                  Effect.catchTag("Environment.NotFound", () =>
                    Effect.fail(new ToolFailure({ message: `Working directory does not exist: ${workdir.absolute}` })),
                  ),
                )
                if (type !== "directory")
                  return yield* new ToolFailure({
                    message: `Working directory is not a directory: ${workdir.absolute}`,
                  })
              }
              const lockTargets = approved.size ? [...approved.values()] : paths
              return yield* apply(hunks, approved).pipe(fileMutation.withLock(lockTargets))
            }).pipe(Effect.mapError(toolFailure("Unable to apply patch")))
          },
        }),
      )
      .pipe(Effect.orDie)
  }),
}

function errorMessage(error: unknown) {
  if (error instanceof Environment.NotFound) return "file does not exist"
  if (error instanceof Environment.WrongKind)
    return error.actual === "directory" ? "path is a directory" : `path is ${error.actual}`
  if (error instanceof Environment.Failed) return errorMessage(error.cause)
  return error instanceof Error ? error.message : String(error)
}

function patchFile(change: Prepared, after = change.after): typeof FileDiff.Info.Type {
  const target = (change.type === "update" ? change.moveTarget : undefined)?.resource ?? change.target.resource
  const diff = fileDiff(
    change.target.absolute,
    change.before,
    after,
    change.type === "add" && !change.existed ? "added" : change.type === "delete" ? "deleted" : "modified",
  )
  return {
    ...diff,
    file: target,
    // A deleted file's patch is the only record of its text once it is gone, so keep its indentation.
    patch: change.type === "delete" ? diff.patch : trimDiff(diff.patch),
  }
}

function trimDiff(diff: string) {
  const lines = diff.split("\n")
  const content = lines.filter(
    (line) =>
      (line.startsWith("+") || line.startsWith("-") || line.startsWith(" ")) &&
      !line.startsWith("---") &&
      !line.startsWith("+++"),
  )
  if (content.length === 0) return diff
  const indent = content.reduce((result, line) => {
    const value = line.slice(1)
    if (value.trim().length === 0) return result
    return Math.min(result, value.match(/^(\s*)/)?.[1].length ?? result)
  }, Infinity)
  if (indent === Infinity || indent === 0) return diff
  return lines
    .map((line) => {
      if (
        (line.startsWith("+") || line.startsWith("-") || line.startsWith(" ")) &&
        !line.startsWith("---") &&
        !line.startsWith("+++")
      ) {
        return line[0] + line.slice(1 + indent)
      }
      return line
    })
    .join("\n")
}

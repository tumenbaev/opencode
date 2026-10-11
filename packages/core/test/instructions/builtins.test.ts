import { describe, expect } from "bun:test"
import os from "os"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Location } from "@opencode/core/location"
import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { AbsolutePath } from "@opencode/core/schema"
import { InstructionBuiltIns } from "@opencode/core/instructions/builtins"
import { location } from "../fixture/location"
import { testEffect } from "../lib/effect"
import { readInitial, readUpdate } from "../lib/instructions"

const directory = AbsolutePath.make(FSUtil.resolve("/repo/packages/core"))
const projectDirectory = AbsolutePath.make(FSUtil.resolve("/repo"))
const timestamp = Date.parse("2026-06-03T12:00:00.000Z")
const temporary = os.tmpdir()
const locationLayer = Layer.succeed(
  Location.Service,
  Location.Service.of(
    location(
      { directory },
      { projectDirectory, vcs: { type: "git", store: AbsolutePath.make(FSUtil.resolve("/repo/.git")) } },
    ),
  ),
)
const it = testEffect(
  AppNodeBuilder.build(InstructionBuiltIns.node, [
    Location.node.replace(locationLayer),
    Global.node.replace(Global.layerWith({ config: temporary, tmp: temporary })),
  ]),
)
const sameRoot = testEffect(
  AppNodeBuilder.build(InstructionBuiltIns.node, [
    Location.node.replace(Layer.succeed(Location.Service, Location.Service.of(location({ directory })))),
    Global.node.replace(Global.layerWith({ config: temporary, tmp: temporary })),
  ]),
)

describe("InstructionBuiltIns", () => {
  it.effect("omits and removes the server temporary directory when running on a paired machine", () =>
    Effect.gen(function* () {
      const context = yield* InstructionBuiltIns.Service

      const remote = yield* readInitial(yield* context.load({ cwd: { path: "gpu:/work/app", machine: "gpu" } }))
      expect(remote.values["core/temp-dir"]).toBeUndefined()
      expect(remote.text).not.toContain(temporary)

      const local = yield* readInitial(yield* context.load())
      expect(local.values["core/temp-dir"]).toBe(temporary)
      // claude-agent drops the environment, so the temporary directory must not be part of it.
      expect(local.values["core/environment"]).not.toContain(temporary)

      const movedToRemote = yield* readUpdate(
        yield* context.load({ cwd: { path: "gpu:/work/app", machine: "gpu" } }),
        local,
      )
      expect(movedToRemote.values["core/temp-dir"]).toBeUndefined()
      expect(movedToRemote.text).toContain("Machine: gpu")
      expect(movedToRemote.text).toContain(
        `The server temporary directory ${temporary} no longer applies while running on another machine.`,
      )

      const movedBack = yield* readUpdate(yield* context.load(), movedToRemote)
      expect(movedBack.values["core/temp-dir"]).toBe(temporary)
      expect(movedBack.text).toContain(`Use \`${temporary}\` for temporary work outside the workspace.`)
    }),
  )

  it.effect("does not update again within the same local calendar day", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(timestamp)
      const context = yield* InstructionBuiltIns.Service
      const initialized = yield* readInitial(yield* context.load())

      yield* TestClock.setTime(timestamp + 60 * 60 * 1000)
      expect((yield* readUpdate(yield* context.load(), initialized)).changed).toBe(false)
    }),
  )

  it.effect("loads compact location-scoped environment instructions without date or git status", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(timestamp)
      const context = yield* InstructionBuiltIns.Service
      const initialized = yield* readInitial(yield* context.load())

      expect(initialized.text).toBe(
        [
          `<env>Default workdir: ${directory}; Workspace root folder: ${projectDirectory}; OS: ${process.platform}</env>`,
          "",
          `Use \`${temporary}\` for temporary work outside the workspace. It already exists and is pre-approved for external-directory access.`,
        ].join("\n"),
      )
    }),
  )

  it.effect("does not inject instruction updates when the date changes", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(timestamp)
      const context = yield* InstructionBuiltIns.Service
      const initialized = yield* readInitial(yield* context.load())

      yield* TestClock.setTime(timestamp + 24 * 60 * 60 * 1000)
      const refreshed = yield* readUpdate(yield* context.load(), initialized)

      expect(refreshed.changed).toBe(false)
    }),
  )

  sameRoot.effect("omits the workspace root when it matches the working directory", () =>
    Effect.gen(function* () {
      const context = yield* InstructionBuiltIns.Service
      const initialized = yield* readInitial(yield* context.load())
      expect(initialized.text).toContain(`<env>Default workdir: ${directory}; OS: ${process.platform}</env>`)
      expect(initialized.text).not.toContain("Workspace root")
    }),
  )
})

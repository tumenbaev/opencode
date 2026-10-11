export * as InstructionBuiltIns from "./builtins.js"

import { makeLocationNode } from "@opencode/util/effect/app-node"
import { Context, Effect, Layer, Schema } from "effect"
import { Global } from "@opencode/util/global"
import { FSUtil } from "@opencode/util/fs-util"
import { Location } from "../location.js"
import { Instructions } from "./index.js"

/** A session's working directory as the model writes it, when one is set. */
export interface Cwd {
  /** A path on this server, or `machine:/path` for a paired machine. */
  readonly path: string
  /** The machine holding the directory, when it is not this server. */
  readonly machine?: string
}

export interface Interface {
  /** Loads the built-in instructions, with the session's working directory when it has one. */
  readonly load: (input?: { readonly cwd?: Cwd }) => Effect.Effect<Instructions.List>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/InstructionBuiltIns") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const global = yield* Global.Service
    const location = yield* Location.Service
    const fs = yield* FSUtil.Service
    const defaultTmp =
      process.platform === "darwin"
        ? yield* fs.realPath(Global.Path.tmp).pipe(Effect.orElseSucceed(() => undefined))
        : undefined
    const temporary = process.platform === "darwin" && global.tmp === defaultTmp ? "${TMPDIR}/opencode" : global.tmp
    return Service.of({
      load: (input) =>
        Effect.succeed(
          Instructions.combine([
            Instructions.make({
              key: Instructions.Key.make("core/environment"),
              codec: Schema.toCodecJson(Schema.String),
              read: Effect.sync(() =>
                environment(input?.cwd, {
                  directory: location.directory,
                  projectDirectory: location.project.directory,
                  platform: process.platform,
                }),
              ),
              render: {
                initial: (environment) => environment,
                changed: (_previous, environment) =>
                  ["The environment you are running in is now:", environment].join("\n"),
              },
            }),
            // Separate from the environment, which claude-agent drops in favor of Claude Code's own.
            Instructions.make({
              key: Instructions.Key.make("core/temp-dir"),
              codec: Schema.toCodecJson(Schema.String),
              read: Effect.succeed(input?.cwd?.machine ? Instructions.removed : temporary),
              render: {
                initial: preferTemporary,
                changed: (_previous, path) => preferTemporary(path),
                removed: (path) =>
                  `The server temporary directory ${path} no longer applies while running on another machine.`,
              },
            }),
          ]),
        ),
    })
  }),
)

/**
 * The environment block. A cwd on a paired machine is a different computer, so this server's
 * workspace, repository and platform are left out rather than claimed for it.
 */
function environment(
  cwd: Cwd | undefined,
  local: {
    readonly directory: string
    readonly projectDirectory: string
    readonly platform: string
  },
) {
  if (!cwd || (cwd.machine === undefined && cwd.path === local.directory))
    return box([
      `Default workdir: ${local.directory}`,
      ...(local.directory === local.projectDirectory ? [] : [`Workspace root folder: ${local.projectDirectory}`]),
      `OS: ${local.platform}`,
    ])
  if (cwd.machine)
    return box([
      `Default workdir: ${cwd.path}`,
      `Machine: ${cwd.machine}`,
      `Commands and relative paths run on ${cwd.machine}, not on this server.`,
    ])
  return box([`Default workdir: ${cwd.path}`, `OS: ${local.platform}`])
}

const box = (lines: ReadonlyArray<string>) => `<env>${lines.join("; ")}</env>`

const preferTemporary = (path: string) =>
  `Use \`${path}\` for temporary work outside the workspace. It already exists and is pre-approved for external-directory access.`

export const node = makeLocationNode({ service: Service, layer, deps: [Global.node, Location.node, FSUtil.node] })

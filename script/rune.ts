import { $ } from "bun"
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"

const desktop = path.resolve(import.meta.dir, "../packages/desktop")
const cache = path.resolve(process.env.XDG_CACHE_HOME || path.join(homedir(), ".cache"), "opencode-rune")
const binary = path.join(cache, "opencode-cli")

// Download and verify upstream before interrupting the running service.
async function prepare(dir: string) {
  const response = await fetch("https://registry.npmjs.org/@opencode/cli/latest")
  if (!response.ok) throw new Error(`Could not resolve upstream OpenCode: HTTP ${response.status}`)
  const { version } = await response.json()
  const expected = `opencode v${version}`
  if ((await Bun.file(binary).exists()) && (await $`${binary} --version`.text()).trim() === expected) return

  const target = `${process.platform}-${process.arch}`
  await $`bun scripts/fetch-cli.mjs --target ${target} --version ${version} --dest ${dir}`.cwd(desktop)
  const staged = path.join(dir, "opencode-cli")
  if ((await $`${staged} --version`.text()).trim() !== expected) throw new Error("Unexpected upstream CLI version")
  await rename(staged, binary)
}

async function preview(dir: string) {
  if (!Bun.which("sqlite3")) throw new Error("Install sqlite3 to snapshot the production database")
  const source = (await $`opencode debug paths db`.text()).trim()
  if (path.basename(source) !== "opencode-production.db" || !(await Bun.file(source).exists())) {
    throw new Error(`Expected the production fork on PATH, got database: ${source}`)
  }
  await prepare(dir)
  const status = (await $`opencode service status`.text()).trim()
  if (status === "stopped") throw new Error("Start the production service first: opencode service start")
  const { port } = new URL(status)
  if (!port) throw new Error(`Missing service port: ${status}`)

  let interrupted = false
  let server: Bun.Subprocess | undefined
  function stop() {
    interrupted = true
    server?.kill()
  }
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, stop)
  try {
    console.log("Stopping Solid and taking a disposable database snapshot…")
    await $`opencode service stop`
    if (interrupted) return
    await $`sqlite3 -init /dev/null -readonly ${source} ".backup opencode-rune.db"`.cwd(dir)
    if (interrupted) return

    console.log("Rune preview: Ctrl+C to discard the snapshot and restart Solid.")
    server = Bun.spawn([binary, "serve", "--hostname", "127.0.0.1", "--port", port], {
      // Only the launcher should receive terminal Ctrl+C; it forwards shutdown once.
      detached: true,
      env: { ...process.env, OPENCODE_WEB_DIR: undefined, OPENCODE_DB: path.join(dir, "opencode-rune.db") },
      stdout: "inherit",
      stderr: "inherit",
    })
    const code = await server.exited
    if (!interrupted) process.exitCode = code
  } finally {
    server = undefined
    console.log("Restarting Solid…")
    await $`opencode service start`
  }
}

await mkdir(cache, { recursive: true })
const dir = await mkdtemp(path.join(cache, "preview-"))
try {
  await preview(dir)
} finally {
  await rm(dir, { recursive: true, force: true })
}

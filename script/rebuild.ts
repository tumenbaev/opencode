import { $ } from "bun"
import path from "node:path"

// The SolidJS browser client is a separate sibling repository.
const root = path.resolve(import.meta.dir, "..")
const solid = path.resolve(root, "../opencode-solid")
const args = process.argv.slice(2)
if (args.length > 1 || (args.length && !["--web", "--cli"].includes(args[0]))) {
  throw new Error("Usage: bun script/rebuild.ts [--web | --cli]")
}
const web = args[0] !== "--cli"
const cli = args[0] !== "--web"

if (web && !(await Bun.file(path.join(solid, "packages/app/package.json")).exists())) {
  throw new Error(`Missing SolidJS client. Run: git clone https://github.com/tumenbaev/opencode-solid.git "${solid}"`)
}

process.chdir(root)
if (cli) await $`bun install --filter @opencode/cli --frozen-lockfile`
if (web) {
  await $`bun install --filter @opencode/app --frozen-lockfile`.cwd(solid)
  if (cli) {
    const { Script } = await import("../packages/script/src/index")
    process.env.OPENCODE_CHANNEL = Script.channel
    process.env.OPENCODE_VERSION = Script.version
  }
  await $`bun run --cwd packages/app build`.cwd(solid).env({
    ...process.env,
    VITE_OPENCODE_SERVER_MODE: "origin",
    VITE_OPENCODE_VERSION: process.env.OPENCODE_VERSION,
  })
}
if (cli) await $`bun run --cwd packages/cli build --single --skip-install --skip-web-ui`

// Setting service env stops the service, so leave this one-time step to the user.
console.log(
  `One-time setup (stops the service): opencode service set env OPENCODE_WEB_DIR "${solid}/packages/app/dist"`,
)

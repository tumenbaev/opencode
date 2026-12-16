import { $ } from "bun"
import { copyFile, mkdir, mkdtemp, rename, rm } from "node:fs/promises"
import path from "node:path"

// Restore the pre-Rune binary only. The source branches and session database stay in place.
const root = path.resolve(import.meta.dir, "..")
const backup = path.resolve(root, "../opencode-backup/opencode")
const bin = path.join(root, `packages/cli/dist/cli-${process.platform}-${process.arch}/bin`)
const target = path.join(bin, "opencode")

if (!(await Bun.file(backup).exists())) throw new Error(`Missing pre-Rune backup: ${backup}`)
await mkdir(bin, { recursive: true })
const temp = await mkdtemp(path.join(bin, ".rollback-"))
try {
  const staged = path.join(temp, "opencode")
  await copyFile(backup, staged)
  const version = (await $`${staged} --version`.text()).trim()
  if (!version.startsWith("opencode v0.0.0-production-")) throw new Error(`Unexpected backup: ${version}`)

  // The old build embedded SolidJS and had no web directory override. Unsetting it stops the service.
  await $`${staged} service unset env OPENCODE_WEB_DIR`
  await rename(staged, target)
  await $`${target} service start`
  console.log(`Restored ${version}`)
} finally {
  await rm(temp, { recursive: true, force: true })
}

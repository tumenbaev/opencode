import { expect, test } from "bun:test"
import { InputRenderable } from "@opentui/core"
import { createAppFixture } from "./fixture/app"
import { directory, json } from "./fixture/tui-client"
import { waitForHighlightedFrame } from "./fixture/frame"
import { takeDraft } from "../src/component/prompt/draft-stash"

const base = {
  id: "ses_revert_keep_files",
  title: "Revert keep files",
  projectID: "proj_test",
  location: { directory },
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated: 0 },
}
const ask = { type: "user", id: "msg_01", text: "Keep my edits", time: { created: 1 } }
const reply = {
  type: "assistant",
  id: "msg_02",
  agent: "build",
  model: { providerID: "fixture", id: "fixture" },
  finish: "stop",
  time: { created: 2, completed: 3 },
  content: [{ type: "text", text: "Done editing" }],
}
const later = { type: "user", id: "msg_03", text: "Follow up", time: { created: 4 } }

async function open(revert?: Record<string, unknown>, menu = true) {
  for (const id of [undefined, base.id]) takeDraft(id)
  const session = revert ? { ...base, revert } : base
  const staged: unknown[] = []
  const nextStage = Promise.withResolvers<unknown>()
  const app = await createAppFixture({
    width: 100,
    height: 30,
    config: { animations: false, tabs: { enabled: false } },
    args: { sessionID: base.id },
    fetch: async (url, request) => {
      if (url.pathname === "/api/session") return json({ data: [session], cursor: {} })
      if (url.pathname === "/api/session/active") return json({ data: {} })
      if (url.pathname === `/api/session/${base.id}`) return json({ data: session })
      if (url.pathname === `/api/session/${base.id}/inbox`) return json({ data: [] })
      if (url.pathname === `/api/session/${base.id}/permission`) return json({ data: [] })
      if (url.pathname === `/api/session/${base.id}/message`)
        return json({ data: revert ? [later, reply, ask] : [reply, ask], cursor: {} })
      if (url.pathname === `/api/session/${base.id}/interrupt`) return json({ interrupted: true })
      if (url.pathname === `/api/experimental/session/${base.id}/wait`) return new Response(null, { status: 204 })
      if (request.method === "POST" && url.pathname === `/api/session/${base.id}/revert/stage`) {
        const body = await request.json()
        staged.push(body)
        nextStage.resolve(body)
        return json({ data: { messageID: ask.id, files: [] } })
      }
      return undefined
    },
  })
  await app.ready
  await waitForHighlightedFrame(app, (frame) => frame.includes(ask.text) && frame.includes("Done editing"))
  if (!menu) return { app, menu: "", staged, nextStage }
  const rows = app.captureCharFrame().split("\n")
  const y = rows.findIndex((row) => row.includes(ask.text))
  const x = rows[y]!.indexOf(ask.text) + 2
  await app.mockMouse.click(x, y)
  // DialogSelect focuses its filter on a timer; wait for focus before typing so keys are not dropped.
  const opened = await app.waitForFrame(
    (frame) =>
      frame.includes("Revert including files") && app.renderer.currentFocusedRenderable instanceof InputRenderable,
  )
  return { app, menu: opened, staged, nextStage }
}

async function undo(app: Awaited<ReturnType<typeof open>>["app"]) {
  await app.mockInput.typeText("/undo")
  await app.waitForFrame((frame) => frame.includes("Undo previous message"))
  app.mockInput.pressEnter()
}

test("/undo leaves the file default to the server, which keeps files", async () => {
  const { app, nextStage } = await open(undefined, false)
  await using _ = app
  await undo(app)
  expect(await nextStage.promise).toEqual({ messageID: ask.id })
})

test("/undo warns and sends no request while a file revert is pending", async () => {
  const { app, staged } = await open(
    {
      messageID: later.id,
      snapshot: "snap_1",
      files: [{ file: "a.ts", status: "modified", additions: 1, deletions: 1, patch: "" }],
    },
    false,
  )
  await using _ = app
  await undo(app)
  await app.waitForFrame((frame) => frame.includes("Send a message or run /redo first."))
  expect(staged).toEqual([])
})

test("Revert stages with files: false and restores the prompt", async () => {
  const { app, menu, nextStage } = await open()
  await using _ = app
  expect(menu).toContain("undo messages only")

  await app.mockInput.typeText("Revert")
  await app.waitForFrame((frame) => !frame.includes("Jump to") && frame.includes("undo messages only"))
  app.mockInput.pressEnter()

  expect(await nextStage.promise).toEqual({ messageID: ask.id, files: false })
  await app.waitForFrame((frame) => frame.split(ask.text).length - 1 === 2)
})

test("Revert including files sits below Revert, restores files and restores the prompt", async () => {
  const { app, menu, nextStage } = await open()
  await using _ = app
  expect(menu.indexOf("undo messages only")).toBeLessThan(menu.indexOf("undo messages and edits"))

  await app.mockInput.typeText("including files")
  await app.waitForFrame((frame) => !frame.includes("Jump to") && frame.includes("undo messages and edits"))
  app.mockInput.pressEnter()

  expect(await nextStage.promise).toEqual({ messageID: ask.id, files: true })
  await app.waitForFrame((frame) => frame.split(ask.text).length - 1 === 2)
})

test("Revert warns and sends no request while a file revert is pending", async () => {
  const { app, menu, staged } = await open({
    messageID: later.id,
    snapshot: "snap_1",
    files: [{ file: "a.ts", status: "modified", additions: 1, deletions: 1, patch: "" }],
  })
  await using _ = app
  expect(menu).toContain("file revert pending")

  await app.mockInput.typeText("Revert")
  await app.waitForFrame((frame) => !frame.includes("Jump to") && frame.includes("file revert pending"))
  app.mockInput.pressEnter()

  const frame = await app.waitForFrame(
    (frame) => !frame.includes("Revert including files") && frame.includes("Send a message or run /redo first."),
  )
  expect(staged).toEqual([])
  expect(frame.split(ask.text).length - 1).toBe(1)
})

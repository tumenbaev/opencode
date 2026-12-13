import { expect, test, type Page } from "@playwright/test"
import { fixture, installStressSessionTabs, mockStressTimeline } from "../utils/session-fixture"
import { sessionHref, draftHref } from "../utils/app"
import { openWithDirection } from "../utils/direction"
import { userMessage, userText } from "../utils/timeline"
import { fileDiff, openDraft, openSession } from "../utils/workspace"

test.describe("landscape phone", () => {
  const portrait = { width: 393, height: 852 }
  const landscape = { width: portrait.height, height: portrait.width }
  test.use({ viewport: portrait, hasTouch: true, isMobile: true })

  test("rotation gives the active session view the full safe area and preserves the draft", async ({ page }) => {
    const { editor, push, session, directory } = await openSession(page, {
      name: "Reader",
      pageMessages: () => ({ items: [userMessage([userText("Review this file")])] }),
      vcsDiff: [fileDiff("reader.ts")],
      onPermissionReply: () => {},
    })

    const tabs = page.getByRole("tablist", { name: "Session view", exact: true })
    const titlebar = page.locator('[data-slot="titlebar-v2"]')
    const message = page.getByText("Review this file", { exact: true })
    const content = page.locator('[data-slot="session-turn-message-content"]')
    const bar = page.locator('[data-slot="composer-touch-bar"]')
    await expect(message).toBeInViewport()
    await expect.poll(() => content.boundingBox()).toMatchObject({ x: 8, width: portrait.width - 16 })
    await editor.tap()
    await editor.fill("Unsent draft")
    await expect(bar).toBeVisible()

    const cdp = await page.context().newCDPSession(page)
    const insets = { left: 54, right: 18, bottom: 21 }
    await page.setViewportSize(landscape)
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
    await expect(titlebar).toBeHidden()
    await expect(tabs).toBeHidden()
    await expect(page.locator('[data-slot="session-mobile-view-navigation"]')).toBeHidden()
    await expect(editor).toBeHidden()
    await expect(editor).not.toBeFocused()
    await expect(bar).toBeHidden()
    await expect(message).toBeInViewport()
    const timeline = page.locator('[data-slot="session-timeline-visible"]')
    const width = landscape.width - insets.left - insets.right
    const height = landscape.height - insets.bottom
    await expect.poll(() => timeline.boundingBox()).toMatchObject({ y: 0, height })
    await expect.poll(() => content.boundingBox()).toMatchObject({ x: insets.left, width })

    await push([
      {
        id: "evt_reader_permission",
        created: 1700000001000,
        location: { directory },
        type: "permission.asked",
        data: { id: "per_reader", sessionID: session.id, action: "shell", resources: ["git status"], metadata: {} },
      },
    ])
    const allow = page.getByRole("button", { name: "Allow once" })
    await allow.tap()
    await expect(allow).toBeHidden()
    await expect(editor).toBeHidden()

    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: {} })
    await page.setViewportSize(portrait)
    await expect(titlebar).toBeVisible()
    await expect(editor).toBeVisible()
    await expect(editor).toHaveText("Unsent draft")
    await tabs.getByRole("tab", { name: "Changes" }).tap()
    const file = page.getByRole("button", { name: "reader.ts", exact: true })
    await expect(file).toBeInViewport()
    await page.setViewportSize(landscape)
    await expect(file).toBeInViewport()
    await expect(page.locator('[data-slot="session-review-scroll"]')).toHaveCSS("height", `${landscape.height}px`)
    await page.setViewportSize(portrait)
    await expect(tabs.getByRole("tab", { selected: true })).toHaveText("Changes")
  })

  test("a new session keeps its titlebar, input and touch bar within the safe area on rotation", async ({ page }) => {
    const { editor } = await openDraft(page, { name: "SafeArea" })
    await editor.tap()
    const titlebar = page.locator('[data-slot="titlebar-v2"]')
    const composer = page.locator('[data-component="composer"]')
    const bar = page.locator('[data-slot="composer-touch-bar"]')
    await expect(bar.getByRole("button", { name: "Send", exact: true })).toBeVisible()

    const cdp = await page.context().newCDPSession(page)
    await page.setViewportSize(landscape)

    for (const [left, right] of [
      [54, 18],
      [18, 54],
      [0, 0],
    ]) {
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { left, right } })
      const width = landscape.width - left - right

      for (const region of [titlebar, composer, bar]) {
        await expect.poll(() => region.boundingBox()).toMatchObject({ x: left, width })
      }

      await expect(page.locator("html")).toHaveJSProperty("scrollWidth", landscape.width)
    }
  })
})

for (const direction of ["ltr", "rtl"] as const) {
  test(`bottom mobile navigation adds no extra top panel gutter in ${direction}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await mockStressTimeline(page)
    await page.addInitScript(() => {
      localStorage.setItem("settings.v3", JSON.stringify({ general: { mobileTitlebarPosition: "bottom" } }))
    })
    await openWithDirection(page, "/", direction)
    const panel = page.locator('[data-slot="home-panel"]')
    await expect(panel).toHaveCSS("--shell-top-inset", "0px")
    await expect
      .poll(async () => {
        const titlebar = await page.locator('[data-slot="titlebar-v2"]').boundingBox()
        const main = await page.getByRole("main").boundingBox()

        return titlebar && main && titlebar.y >= main.y + main.height
      })
      .toBe(true)
    await expect
      .poll(async () => {
        const bounds = await panel.boundingBox()
        const main = await page.getByRole("main").boundingBox()

        return bounds && main && bounds.y - main.y
      })
      .toBe(0)
  })

  for (const screen of [
    { name: "home", href: () => "/", panel: (page: Page) => page.locator('[data-slot="home-panel"]') },
    {
      name: "new-session",
      href: () => draftHref("shell-spacing-draft"),
      panel: (page: Page) => page.locator('[data-component="new-session"]'),
    },
    {
      name: "session",
      href: () => sessionHref(fixture.targetID),
      panel: (page: Page) => page.locator('[data-slot="session-chat-panel"]'),
    },
    { name: "settings", href: () => "/settings", panel: (page: Page) => page.getByTestId("settings-screen") },
  ]) {
    test(`${screen.name} keeps an 8px top gutter and fits the mobile shell in ${direction}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await mockStressTimeline(page)

      if (screen.name === "new-session") await installStressSessionTabs(page, { draftID: "shell-spacing-draft" })
      await openWithDirection(page, screen.href(), direction)
      await expect(page.locator("html")).toHaveAttribute("dir", direction)

      const panel = screen.panel(page)

      await expect(panel).toBeVisible()
      await expect(panel).toHaveCSS("--shell-top-inset", "8px")
      await expect
        .poll(async () => {
          const bounds = await panel.boundingBox()
          const main = await page.getByRole("main").boundingBox()

          return bounds && main && bounds.y - main.y
        })
        .toBe(8)
      await expect
        .poll(async () => {
          const bounds = await panel.boundingBox()

          return bounds && { x: bounds.x, width: bounds.width }
        })
        .toEqual(
          screen.name === "session" || screen.name === "new-session" ? { x: 0, width: 390 } : { x: 2, width: 386 },
        )

      // The existing desktop gutter must return at the responsive breakpoint.
      await page.setViewportSize({ width: 768, height: 900 })
      await expect(panel).toHaveCSS("--shell-inline-inset", "8px")
      await expect(panel).toHaveCSS("--shell-top-inset", "8px")

      if (screen.name === "session") return
      await expect
        .poll(async () => {
          const bounds = await panel.boundingBox()
          const main = await page.getByRole("main").boundingBox()

          return bounds && main && { x: bounds.x - main.x, width: main.width - bounds.width }
        })
        .toEqual({ x: 8, width: 16 })
    })
  }
}

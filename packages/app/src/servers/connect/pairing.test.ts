import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { bareServerAddress, legacyPairingLink, pairingLink, redeemBrowserPairing } from "./pairing"

describe("pairing link", () => {
  test("reads the server address and code from opencode pair links", () => {
    expect(pairingLink(" http://192.168.1.2:49374/auth/connect/abc_DEF-123 ")).toEqual({
      urls: ["http://192.168.1.2:49374"],
      code: "abc_DEF-123",
    })
  })

  test("reads every server address from opencode pair QR codes", () => {
    expect(
      pairingLink(
        JSON.stringify({ code: "abc_DEF-123", urls: ["http://192.168.1.2:49374", "http://100.64.0.3:49374"] }),
      ),
    ).toEqual({
      urls: ["http://192.168.1.2:49374", "http://100.64.0.3:49374"],
      code: "abc_DEF-123",
    })
  })

  test("reads the server name a QR code carries", () => {
    expect(
      pairingLink(JSON.stringify({ code: "abc", urls: ["http://192.168.1.2:49374"], name: "Anomaly Box" })),
    ).toEqual({
      urls: ["http://192.168.1.2:49374"],
      code: "abc",
      name: "Anomaly Box",
    })
  })

  test("rejects other URLs", () => {
    expect(pairingLink("http://192.168.1.2:49374/auth/connect/")).toBeUndefined()
    expect(pairingLink("http://192.168.1.2:49374/auth/connect/abc/extra")).toBeUndefined()
    expect(pairingLink("http://192.168.1.2:49374/connect#abc")).toBeUndefined()
    expect(pairingLink("opencode-ios://auth/connect/abc")).toBeUndefined()
    expect(pairingLink("192.168.1.2:49374")).toBeUndefined()
  })

  test("rejects malformed QR payloads", () => {
    expect(pairingLink(JSON.stringify({ code: "abc", urls: [] }))).toBeUndefined()
    expect(pairingLink(JSON.stringify({ code: "a/b", urls: ["http://192.168.1.2:49374"] }))).toBeUndefined()
    expect(pairingLink(JSON.stringify({ code: "abc", urls: ["opencode-ios://host"] }))).toBeUndefined()
    expect(pairingLink(JSON.stringify({ urls: ["http://192.168.1.2:49374"] }))).toBeUndefined()
    expect(pairingLink("{not json")).toBeUndefined()
  })

  test("treats only a host without a path as a server address typed into the pairing link field", () => {
    expect(bareServerAddress("192.168.1.2:4096")).toBe("http://192.168.1.2:4096")
    expect(bareServerAddress("https://opencode.example.com/")).toBe("https://opencode.example.com")
    expect(bareServerAddress("localhost")).toBe("http://localhost")
    expect(bareServerAddress("devbox:4096")).toBe("http://devbox:4096")
    expect(bareServerAddress("[::1]:4096")).toBe("http://[::1]:4096")
    expect(bareServerAddress("abc_DEF-123")).toBeUndefined()
    expect(bareServerAddress("http://192.168.1.2:4096/auth/connect/")).toBeUndefined()
    expect(bareServerAddress("http://192.168.1.2:4096/auth/connect/…")).toBeUndefined()
    expect(bareServerAddress("http://192.168.1.2:4096/connect")).toBeUndefined()
  })

  test("recognizes the credential links that servers printed before one-time links", () => {
    expect(legacyPairingLink("http://192.168.1.2:49374/connect#eyJ1c2VybmFtZSI6Im9wZW5jb2RlIn0")).toBe(true)
    expect(legacyPairingLink("http://192.168.1.2:49374/connect?data=eyJ1c2VybmFtZSI6Im9wZW5jb2RlIn0")).toBe(true)
    expect(legacyPairingLink("http://192.168.1.2:49374/connect")).toBe(false)
    expect(legacyPairingLink("http://192.168.1.2:49374/auth/connect/abc")).toBe(false)
  })
})

describe("browser pairing redirect", () => {
  const original = window.location.href
  const origin = "http://pair.example.test:4096"

  afterEach(() => {
    window.location.href = original
  })

  test("replaces the fragment before making one same-origin JSON exchange", async () => {
    window.location.href = `${origin}/opencode/?view=files#pair=abc_DEF-123`
    const exchange = async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(location.href).toBe(`${origin}/opencode/?view=files`)
      expect(String(url)).toBe(`${origin}/opencode/auth/connect/abc_DEF-123`)
      const headers = new Headers(init?.headers)
      expect(headers.get("accept")).toBe("application/json")
      expect(headers.has("authorization")).toBe(false)
      expect(init).toMatchObject({
        method: "GET",
        mode: "same-origin",
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      })
      return Response.json({ token: "123.session-token" })
    }
    const request = spyOn(globalThis, "fetch").mockImplementation(Object.assign(exchange, { preconnect: () => {} }))

    try {
      const length = history.length
      await expect(redeemBrowserPairing(`${origin}/opencode`)).resolves.toEqual({
        type: "paired",
        pairing: { url: `${origin}/opencode`, password: "123.session-token" },
      })
      expect(history.length).toBe(length)
      await expect(redeemBrowserPairing(`${origin}/opencode`)).resolves.toBeUndefined()
      expect(request).toHaveBeenCalledTimes(1)
    } finally {
      request.mockRestore()
    }
  })

  test("ignores normal anchors and doesn't send stray, invalid or off-origin codes to any server", async () => {
    const request = spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected request"))

    try {
      window.location.href = `${origin}/#line-3`
      await expect(redeemBrowserPairing(origin)).resolves.toBeUndefined()
      expect(location.hash).toBe("#line-3")

      for (const server of [undefined, "http://pair.example.test:4097", "https://other.example.test"]) {
        window.location.href = `${origin}/#pair=one-time-code`
        await expect(redeemBrowserPairing(server)).resolves.toEqual({ type: "unreachable" })
        expect(location.hash).toBe("")
      }

      window.location.href = `${origin}/#pair=abc%2Fdef`
      await expect(redeemBrowserPairing(origin)).resolves.toEqual({ type: "expired" })
      expect(location.hash).toBe("")
      expect(request).not.toHaveBeenCalled()
    } finally {
      request.mockRestore()
    }
  })

  test("handles rejected exchanges and invalid token responses without retrying the code", async () => {
    const request = spyOn(globalThis, "fetch")
      .mockRejectedValue(new TypeError("network unavailable"))
      .mockResolvedValueOnce(Response.json({ _tag: "UnauthorizedError", message: "Code expired" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ token: "" }))

    try {
      for (const type of ["expired", "unreachable", "unreachable"] as const) {
        window.location.href = `${origin}/#pair=one-time-code`
        await expect(redeemBrowserPairing(origin)).resolves.toEqual({ type })
        expect(location.hash).toBe("")
      }
      expect(request).toHaveBeenCalledTimes(3)
    } finally {
      request.mockRestore()
    }
  })
})

import { describe, expect, it } from "vitest"
import { articleFromFile, isPdf, looksBinary } from "./import-file"

describe("articleFromFile", () => {
  it("takes the title from a heading on the first line", () => {
    expect(articleFromFile("x.md", "\uFEFF# Refund policy #\r\n\r\nWithin 30 days.")).toEqual({
      title: "Refund policy",
      body: "Within 30 days.",
    })
  })

  it("takes Markdown's backslashes out of the title", () => {
    expect(articleFromFile("x.md", "# \\*100\\* and C:\\temp\n\nText.").title).toBe("*100* and C:\\temp")
  })

  it("falls back to the file name", () => {
    expect(articleFromFile("reset-your_password.pdf", "## Steps\n\nOpen the page.")).toEqual({
      title: "Reset your password",
      body: "## Steps\n\nOpen the page.",
    })
  })
})

describe("file types", () => {
  it("knows a PDF by its content, whatever it's called", async () => {
    expect(await isPdf(new Blob(["%PDF-1.7\n..."]))).toBe(true)
    expect(await isPdf(new Blob(["\n\n%PDF-1.4"]))).toBe(true)
    expect(await isPdf(new Blob(["# How to open a PDF"]))).toBe(false)
  })

  it("tells text from binary files", () => {
    expect(looksBinary("PK\u0003\u0004\u0000")).toBe(true)
    expect(looksBinary("Plain text, with an émoji 🎉")).toBe(false)
  })
})

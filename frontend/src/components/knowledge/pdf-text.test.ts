import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Markdown } from "./markdown"
import { type PdfPage, type PdfText, pdfToMarkdown } from "./pdf-text"

const BODY = 10
const LEFT = 50
const RIGHT = 550

interface LineOptions {
  size?: number
  gap?: number
  x?: number
  full?: boolean
}

/** Lays text out the way a PDF would: each line at the next position down the page. */
class Page {
  readonly items: PdfText[] = []
  private y = 750

  constructor(private readonly x = LEFT) {}

  line(text: string, { size = BODY, gap = size * 1.4, x = this.x, full = false }: LineOptions = {}): this {
    this.y -= gap
    // `full`: the line reaches the right edge, so the text after it wrapped
    this.items.push({
      text,
      x,
      y: this.y,
      size,
      width: full ? RIGHT - x : Math.min(text.length * size * 0.45, RIGHT - x),
    })
    return this
  }

  row(...cells: [text: string, x: number][]): this {
    this.y -= BODY * 1.8
    for (const [text, x] of cells) {
      this.items.push({ text, x, y: this.y, size: BODY, width: text.length * BODY * 0.45 })
    }
    return this
  }

  at(text: string, y: number, x = LEFT): this {
    this.items.push({ text, x, y, size: 8, width: text.length * 4 })
    return this
  }

  get page(): PdfPage {
    return { height: 800, items: this.items }
  }
}

const convert = (...pages: Page[]) => pdfToMarkdown(pages.map((p) => p.page))
const paragraph = (page: Page) =>
  page.line("Most banks show the money within five working days,", { gap: 24, full: true }).line("some take ten.")

describe("pdfToMarkdown", () => {
  it("joins the lines of a paragraph and separates paragraphs", () => {
    const page = new Page()
      .line("Refunds go back to the card you paid with, and most", { full: true })
      .line("banks show them within five days.")
      .line("Ask us if it takes longer.", { gap: 24 })
    expect(convert(page)).toBe(
      "Refunds go back to the card you paid with, and most banks show them within five days.\n\nAsk us if it takes longer."
    )
  })

  it("makes the top heading the title, and smaller ones sections by size", () => {
    const page = new Page().line("Refund policy", { size: 24 })
    page.line("How it works", { size: 16, gap: 30 })
    paragraph(page).line("Exceptions", { size: 13, gap: 26 })
    paragraph(page).line("Time frames", { size: 16, gap: 30 })
    paragraph(page)
    expect(
      convert(page)
        .split("\n")
        .filter((l) => l.startsWith("#"))
    ).toEqual(["# Refund policy", "## How it works", "### Exceptions", "## Time frames"])
  })

  it("takes a heading with no text of its own as the title, even at the size of the others", () => {
    const page = new Page().line("Refund policy", { size: 18 }).line("How it works", { size: 18, gap: 30 })
    paragraph(page).line("Time frames", { size: 18, gap: 30 })
    paragraph(page)
    expect(convert(page)).toMatch(/^# Refund policy\n\n## How it works\n\n[^#]+\n\n## Time frames\n/)
  })

  it("has no title when the document starts with a section among equals", () => {
    const page = new Page().line("Cards", { size: 16 })
    paragraph(page).line("Bank transfers", { size: 16, gap: 30 })
    paragraph(page)
    expect(convert(page)).toMatch(/^## Cards\n/)
  })

  it("joins a heading that wraps", () => {
    const page = new Page()
      .line("What to do when a customer asks for a refund after the", { size: 16, full: true })
      .line("thirty days are over", { size: 16 })
    paragraph(paragraph(page))
    expect(convert(page)).toMatch(
      /^# What to do when a customer asks for a refund after the thirty days are over\n/
    )
  })

  it("writes bullets and numbers as lists, with their wrapped lines", () => {
    const page = new Page()
      .line("You need:", { full: true })
      .line("• An invoice number, which is at the top of every", { full: true })
      .line("invoice we send", { x: LEFT + 10 })
      .line("\uF0B7 Your email address")
      .line("1. Open the ticket.", { gap: 24 })
      .line("2. Press Refund.")
    expect(convert(page)).toBe(
      "You need:\n\n- An invoice number, which is at the top of every invoice we send\n- Your email address\n\n1. Open the ticket.\n2. Press Refund."
    )
  })

  it("takes a line as the size of its text, not of its bullet", () => {
    const page = new Page()
    paragraph(page).line("•", { size: 14, gap: 24 })
    const bullet = page.items.at(-1)!
    page.items.push({
      text: "Monthly plans, at any time before the next",
      x: 64,
      y: bullet.y,
      size: BODY,
      width: RIGHT - 64,
    })
    page.line("invoice", { x: 64 })
    expect(convert(page)).toMatch(/\n\n- Monthly plans, at any time before the next invoice$/)
  })

  it("puts back a word split by a hyphen, and keeps other hyphens", () => {
    const page = new Page()
      .line("Use the self-service page for infor-", { full: true })
      .line("mation about plans.")
    expect(convert(page)).toBe("Use the self-service page for information about plans.")
  })

  it("turns aligned columns into a table, escaping pipes", () => {
    const page = new Page()
    paragraph(page)
      .row(["Method", 50], ["Time", 200])
      .row(["Card", 50], ["5 days", 200])
      .row(["Bank | SEPA", 50], ["3 days", 200])
    expect(convert(page)).toContain(
      "\n\n| Method | Time |\n| --- | --- |\n| Card | 5 days |\n| Bank \\| SEPA | 3 days |"
    )
  })

  it("does not take justified text for a table", () => {
    const page = new Page()
      .row(["Refunds go", 50], ["back to", 150], ["the card", 300])
      .row(["that was used", 50], ["to pay", 190], ["for it", 340])
    expect(convert(page)).not.toContain("|")
  })

  it("keeps lines that were ended on purpose apart", () => {
    const page = new Page()
    paragraph(page).line("Acme Support", { gap: 24 }).line("12 Harbour Street").line("Colombo 01")
    expect(convert(page)).toMatch(/\n\nAcme Support\n\n12 Harbour Street\n\nColombo 01$/)
  })

  it("drops page numbers and repeated headers and footers, but not text that appears once", () => {
    const pages = [1, 2, 3].map((n) => {
      const page = new Page().at("Acme Handbook", 785).at(`Page ${n} of 3`, 20).at(`${n}`, 12)
      if (n === 1) page.at("Updated in May", 775)
      return paragraph(page)
    })
    const text = convert(...pages)
    expect(text).toContain("Updated in May")
    expect(text).not.toMatch(/Handbook|Page \d|\n\d/)
  })

  it("carries a sentence over a page break, and starts a new paragraph after a full stop", () => {
    const first = new Page().line("If nothing has arrived after ten days, reply to your", { full: true })
    const second = new Page().line("ticket and we will trace it.")
    const third = new Page().line("Refunds in cash are not possible.")
    expect(convert(first, second, third)).toBe(
      "If nothing has arrived after ten days, reply to your ticket and we will trace it.\n\nRefunds in cash are not possible."
    )
  })

  it("reads two columns one after the other", () => {
    const left = new Page().line("The first column runs", { full: false }).line("down the page and stops mid")
    const right = new Page(320).line("sentence at the top of the next.")
    expect(convert(Object.assign(new Page(), { items: [...left.items, ...right.items] }))).toContain(
      "stops mid sentence at the top"
    )
  })

  it("escapes a line that only looks like a Markdown heading", () => {
    expect(convert(new Page().line("# of days: 30"))).toBe("\\# of days: 30")
  })

  it.each([
    "Dial *100*1# to check your balance",
    "Set __init__ and _private_ in snake_case_names",
    "Back up C:\\_backup\\*.log and C:\\temp first",
    "Open https://<your-domain>/admin and type `help`",
    "It costs 5 * 3 = 15, or ~~20~~ with ~ten~ more",
    "See [the price list](page 4) and note [1]",
    "+ 94 77 123 4567 is our number",
  ])("shows %j as it was", (text) => {
    const shown = (markdown: string) =>
      renderToStaticMarkup(Markdown({ children: markdown }))
        .replace(/<[^>]+>/g, "")
        .replace(
          /&(lt|gt|quot|#x27|amp);/g,
          (_, name) => ({ lt: "<", gt: ">", quot: '"', "#x27": "'", amp: "&" })[name as "lt"]!
        )
        .trim()
    expect(shown(convert(new Page().line(text)))).toBe(text)
    expect(shown(convert(new Page().line(`• ${text}`)))).toBe(text)
  })

  it("leaves text alone that Markdown wouldn't change", () => {
    const text = "Use snake_case, 5 * 3, ~10 minutes, [1] and C:\\temp"
    expect(convert(new Page().line(text))).toBe(text)
  })

  it("is empty for a scan, which has no text", () => {
    expect(pdfToMarkdown([{ height: 800, items: [] }])).toBe("")
    expect(convert(new Page().line("   "))).toBe("")
  })
})

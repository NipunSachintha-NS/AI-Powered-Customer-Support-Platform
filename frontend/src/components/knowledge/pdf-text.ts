/** A run of text as a PDF places it: origin bottom-left, in points. */
export interface PdfText {
  text: string
  x: number
  y: number
  width: number
  /** Font size */
  size: number
}

export interface PdfPage {
  height: number
  /** In reading order, as the PDF lists them */
  items: PdfText[]
}

interface Cell {
  text: string
  x: number
  right: number
}

interface Line extends PdfText {
  /** The line split at its wide gaps: more than one in a row of a table */
  cells: Cell[]
  page: number
  /** Distance from the top of the page: 0 to 1 */
  depth: number
}

const BULLET = /^(?:[•◦▪▫‣●○■□∙·\uF0B7\uF0A7]\s*|[–—*-]\s+)(?=\S)/
const NUMBERED = /^\d{1,3}[.)]\s+\S/
const PAGE_NUMBER = /^(?:page\s*)?[-–]?\s*\d+\s*[-–]?(?:\s*(?:of|\/)\s*\d+)?$/i
/** Headers and footers sit in the outer 10% of a page */
const MARGIN = 0.1
/** How much larger than the body text a heading is */
const HEADING_SCALE = 1.15
const MAX_HEADING_LENGTH = 150

/**
 * A PDF's text as Markdown. A PDF has no headings or paragraphs, only text at
 * positions, so they are worked out from the font sizes and the spacing. The
 * headings matter most: search and the AI read an article section by section.
 *
 * A title at the top of the first page becomes "# Title".
 * Running headers, footers and page numbers are dropped.
 */
export function pdfToMarkdown(pages: PdfPage[]): string {
  const lines = withoutRunningText(pages.flatMap(toLines), pages.length)
  if (lines.length === 0) return ""

  const bodySize = mostCommonSize(lines)
  const isHeading = (line: Line) =>
    line.size >= bodySize * HEADING_SCALE &&
    line.text.length <= MAX_HEADING_LENGTH &&
    /\p{L}/u.test(line.text) &&
    !BULLET.test(line.text)

  const body = lines.filter((line) => !isHeading(line))
  const lineGap = median(gaps(body)) || bodySize * 1.2
  const textWidth = Math.max(0, ...body.map((line) => line.width))
  const blocks: { kind: "heading" | "text" | "table"; text: string; size: number; last: Line }[] = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const previous = blocks.at(-1)
    const rows = tableAt(lines, i)
    if (rows.length > 1) {
      blocks.push({ kind: "table", text: asTable(rows), size: line.size, last: rows.at(-1)! })
      i += rows.length - 1
    } else if (isHeading(line)) {
      // A long heading wraps onto a second line of the same size
      const wraps =
        previous?.kind === "heading" &&
        sameSize(previous.size, line.size) &&
        isNextLine(previous.last, line) &&
        previous.last.width + firstWordWidth(line) + line.size > textWidth
      if (wraps) {
        previous.text = join(previous.text, escapeMarkdown(line.text))
        previous.last = line
      } else {
        blocks.push({ kind: "heading", text: escapeMarkdown(line.text), size: line.size, last: line })
      }
    } else if (previous?.kind === "text" && continues(previous.last, line, lineGap, body)) {
      previous.text = join(previous.text, escapeMarkdown(line.text))
      previous.last = line
    } else {
      blocks.push({ kind: "text", text: asMarkdown(line.text), size: line.size, last: line })
    }
  }

  const headings = blocks.filter((block) => block.kind === "heading")
  const largest = Math.max(...headings.map((h) => h.size))
  const title = headings[0]
  const titleIndex = blocks.indexOf(title!)
  // The one largest heading, or a heading as large as the others with no text of its own
  const hasTitle =
    title !== undefined &&
    title.last.page === 0 &&
    titleIndex <= 1 &&
    sameSize(title.size, largest) &&
    (headings.filter((h) => sameSize(h.size, largest)).length === 1 || blocks[titleIndex + 1]?.kind === "heading")
  const sectionSize = Math.max(...headings.filter((h) => !(hasTitle && h === title)).map((h) => h.size))

  const output = blocks.map((block) => {
    if (block.kind !== "heading") return block.text
    if (hasTitle && block === title) return `# ${block.text}`
    return `${sameSize(block.size, sectionSize) ? "##" : "###"} ${block.text}`
  })
  // Anything above the title (a date, a company name) goes below it, so the title comes first
  if (hasTitle && titleIndex === 1) output.splice(0, 2, output[1]!, output[0]!)

  return output
    .map((text, i) =>
      i > 0 && listKind(text) && listKind(text) === listKind(output[i - 1]!) ? `\n${text}` : `\n\n${text}`
    )
    .join("")
    .trim()
}

/** Text runs on the same baseline, in order, as one line. */
function toLines(page: PdfPage, pageIndex: number): Line[] {
  const lines: Line[] = []
  let current: Line | undefined
  let longestRun = 0
  let spaceBefore = false
  for (const item of page.items) {
    const text = item.text.replace(/\s+/g, " ")
    if (!text.trim()) {
      spaceBefore ||= text.length > 0
      continue
    }
    const right = item.x + item.width
    const end = current ? current.x + current.width : 0
    if (
      current &&
      Math.abs(item.y - current.y) <= Math.max(item.size, current.size) * 0.4 &&
      item.x >= end - item.size
    ) {
      const gap = item.x - end
      const space = spaceBefore || gap > item.size * 0.15 ? " " : ""
      current.text += space + text
      current.width = Math.max(current.width, right - current.x)
      // A line is the size of most of its text, not of its bullet or a superscript
      if (text.length > longestRun) {
        longestRun = text.length
        current.size = item.size
      }
      const cell = current.cells.at(-1)!
      if (gap >= item.size) {
        current.cells.push({ text, x: item.x, right })
      } else {
        cell.text += space + text
        cell.right = right
      }
    } else {
      current = {
        ...item,
        text,
        cells: [{ text, x: item.x, right }],
        page: pageIndex,
        depth: 1 - item.y / page.height,
      }
      lines.push(current)
      longestRun = text.length
    }
    spaceBefore = false
  }
  return lines.map((line) => ({ ...line, text: line.text.replace(/\s+/g, " ").trim() }))
}

/**
 * Keeps characters that mean something in Markdown as they are: "Dial *100*1#"
 * would lose its asterisks, and "<your-domain>" would disappear as HTML. Only
 * where they have an effect, so the article stays readable in the editor:
 * snake_case and "5 * 3" are fine.
 */
function escapeMarkdown(text: string): string {
  return text
    .replace(/\\(?=[!-/:-@[-`{-~])/g, "\\\\")
    .replace(/(?<!\s)\*|\*(?!\s)/g, "\\*")
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\_")
    .replace(/`|~(?=.*~)|(?<=~.*)~|\[(?=[^\]]*\]\()|<(?=[a-z/!?])/gi, "\\$&")
}

/**
 * The rows of the table that starts at lines[start]; fewer than two means it
 * isn't one. Every column has to line up: justified text has wide gaps too.
 */
function tableAt(lines: Line[], start: number): Line[] {
  const first = lines[start]!
  if (first.cells.length < 2 || BULLET.test(first.text)) return []
  const rows = [first]
  for (const line of lines.slice(start + 1)) {
    const gap = rows.at(-1)!.y - line.y
    const inColumns =
      line.cells.length === first.cells.length &&
      line.cells.every((cell, i) => {
        const above = first.cells[i]!
        const centers = Math.abs(cell.x + cell.right - above.x - above.right) / 2
        return Math.min(Math.abs(cell.x - above.x), Math.abs(cell.right - above.right), centers) < first.size * 0.5
      })
    if (line.page !== first.page || gap <= 0 || gap > first.size * 4 || !inColumns) break
    rows.push(line)
  }
  return rows
}

function asTable(rows: Line[]): string {
  const [header, ...body] = rows.map(
    (row) => `| ${row.cells.map((cell) => escapeMarkdown(cell.text.trim()).replace(/\|/g, "\\|")).join(" | ")} |`
  )
  return [header, `|${" --- |".repeat(rows[0]!.cells.length)}`, ...body].join("\n")
}

/** Drops page numbers, and headers or footers repeated on most pages. */
function withoutRunningText(lines: Line[], pageCount: number): Line[] {
  const inMargin = (line: Line) => line.depth < MARGIN || line.depth > 1 - MARGIN
  // "Page 2 of 9" and "Page 3 of 9" are the same footer
  const key = (line: Line) => line.text.replace(/\d+/g, "#")
  const pagesWith = new Map<string, Set<number>>()
  for (const line of lines.filter(inMargin)) {
    pagesWith.set(key(line), (pagesWith.get(key(line)) ?? new Set()).add(line.page))
  }
  return lines.filter((line) => {
    if (!inMargin(line)) return true
    if (PAGE_NUMBER.test(line.text)) return false
    const count = pagesWith.get(key(line))!.size
    return count < 2 || count < pageCount * 0.5
  })
}

/** Whether `line` carries on the paragraph or list item that `previous` is part of. */
function continues(previous: Line, line: Line, lineGap: number, body: Line[]): boolean {
  if (BULLET.test(line.text) || NUMBERED.test(line.text)) return false
  if (!sameSize(previous.size, line.size)) return false
  // Over a page or column break there is no gap to measure: go by the sentence
  if (line.page !== previous.page || line.y > previous.y) {
    return !/[.!?:]["”’)]?$/.test(previous.text) && /^[\p{Ll}\d(]/u.test(line.text)
  }
  if (previous.y - line.y > lineGap * 1.4) return false
  if (/^\p{Ll}/u.test(line.text)) return true
  // When the next word would have fitted, the line was ended on purpose:
  // the end of a paragraph, an address, a row of a table
  const column = body.filter((other) => Math.abs(other.x - previous.x) < previous.size * 3)
  const rightEdge = Math.max(...column.map((other) => other.x + other.width))
  return previous.x + previous.width + firstWordWidth(line) + previous.size > rightEdge
}

const firstWordWidth = (line: Line) => (line.width / line.text.length) * line.text.split(" ")[0]!.length

function isNextLine(previous: Line, line: Line): boolean {
  const gap = previous.y - line.y
  return previous.page === line.page && gap > 0 && gap < line.size * 1.7
}

/** Joins a wrapped line, undoing a word split by a hyphen ("infor-" + "mation"). */
function join(text: string, next: string): string {
  if (/\p{Ll}-$/u.test(text) && /^\p{Ll}/u.test(next)) return text.slice(0, -1) + next
  return `${text} ${next}`
}

function asMarkdown(text: string): string {
  const bullet = BULLET.test(text) ? "- " : ""
  // A line that happens to start like Markdown is still just text
  return bullet + escapeMarkdown(text.replace(BULLET, "")).replace(/^([#>+])(?=[#\s])/, "\\$1")
}

const listKind = (text: string) => (text.startsWith("- ") ? "bullet" : NUMBERED.test(text) ? "number" : undefined)
const sameSize = (a: number, b: number) => Math.abs(a - b) < 0.6

/** The size most characters are set in. */
function mostCommonSize(lines: Line[]): number {
  const characters = new Map<number, number>()
  for (const { size, text } of lines) {
    const rounded = Math.round(size * 2) / 2
    characters.set(rounded, (characters.get(rounded) ?? 0) + text.length)
  }
  return [...characters].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0]
}

function gaps(lines: Line[]): number[] {
  return lines
    .slice(1)
    .map((line, i) => (line.page === lines[i]!.page ? lines[i]!.y - line.y : 0))
    .filter((gap) => gap > 0)
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

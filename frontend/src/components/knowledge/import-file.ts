/** Larger than any article can be (50,000 characters), with room for Markdown syntax. */
export const MAX_IMPORT_BYTES = 1_000_000
/** A PDF carries fonts and pictures too */
export const MAX_PDF_BYTES = 20_000_000

/** By content, not by name: PDFs start with "%PDF-", give or take a few bytes. */
export async function isPdf(file: Blob): Promise<boolean> {
  return (await file.slice(0, 1024).text()).includes("%PDF-")
}

/**
 * A Markdown or plain-text file as an article: a "# Heading" on its first
 * line becomes the title (and leaves the body), otherwise the file name does.
 */
export function articleFromFile(fileName: string, text: string): { title: string; body: string } {
  const content = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trim()
  const heading = /^#[ \t]+(.+?)[ \t#]*(?:\n|$)/.exec(content)
  if (heading) {
    // Titles are shown as they are, so "5\* hotels" loses the backslash it needed as Markdown
    const title = heading[1]!.replace(/\\([!-/:-@[-`{-~])/g, "$1").trim()
    return { title: title.slice(0, 200), body: content.slice(heading[0].length).trim() }
  }
  const name = fileName
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .trim()
  return { title: (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 200), body: content }
}

/** NUL characters don't occur in text: it's an image, a Word document or another binary file. */
export const looksBinary = (text: string) => text.includes("\u0000")

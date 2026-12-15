import { type PdfPage, pdfToMarkdown } from "./pdf-text"

/** Far more than an article can hold; keeps the browser from grinding through a book. */
const MAX_PAGES = 100

/** The reason a PDF can't be imported, worded for the person importing it. */
export class PdfImportError extends Error {}

/**
 * Reads a PDF's text as Markdown, in the browser: the file never leaves the
 * device, and the API never has to parse a file it can't trust. pdf.js is
 * large, so it's loaded on first use, and works in a Web Worker.
 */
export async function readPdf(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist")
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString()

  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), verbosity: pdfjs.VerbosityLevel.ERRORS })
  try {
    const document = await task.promise
    if (document.numPages > MAX_PAGES) {
      throw new PdfImportError(`That PDF has ${document.numPages} pages. Import one of up to ${MAX_PAGES}.`)
    }
    const pages: PdfPage[] = []
    for (let n = 1; n <= document.numPages; n++) {
      const page = await document.getPage(n)
      const { items } = await page.getTextContent()
      pages.push({
        height: page.view[3]! - page.view[1]!,
        items: items.flatMap((item) =>
          "str" in item
            ? [
                {
                  text: item.str,
                  x: item.transform[4] as number,
                  y: (item.transform[5] as number) - page.view[1]!,
                  width: item.width,
                  size: item.height,
                },
              ]
            : []
        ),
      })
    }
    const markdown = pdfToMarkdown(pages)
    if (!markdown) {
      throw new PdfImportError(
        "No text found in that PDF. It may be a scan (pictures of pages can't be imported), or use fonts that aren't included in the file."
      )
    }
    return markdown
  } catch (error) {
    if (error instanceof pdfjs.PasswordException) {
      throw new PdfImportError("That PDF is protected with a password. Remove it, then import the file again.")
    }
    if (error instanceof pdfjs.InvalidPDFException) {
      throw new PdfImportError("That file is damaged, or isn't really a PDF.")
    }
    throw error
  } finally {
    void task.destroy()
  }
}

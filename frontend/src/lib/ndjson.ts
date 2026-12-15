/** Reads a body with one JSON value per line, each as soon as its line is complete. */
export async function* readNdjson<T>(body: ReadableStream<Uint8Array>): AsyncGenerator<T> {
  const reader = body.getReader()
  // Characters and lines can be split between chunks
  const decoder = new TextDecoder()
  let held = ""
  try {
    for (;;) {
      const { done, value } = await reader.read()
      held += decoder.decode(value, { stream: !done })
      const lines = held.split("\n")
      held = done ? "" : lines.pop()!
      for (const line of lines) if (line.trim()) yield JSON.parse(line) as T
      if (done) return
    }
  } finally {
    // Stopped early: tells the server nobody is reading any more
    await reader.cancel().catch(() => {})
  }
}

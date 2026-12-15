import { describe, expect, it, vi } from "vitest"
import { readNdjson } from "./ndjson"

/** A body that arrives in pieces of `size` bytes. */
function bodyOf(text: string, size: number, onCancel?: () => void) {
  const bytes = new TextEncoder().encode(text)
  let at = 0
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= bytes.length) return controller.close()
      controller.enqueue(bytes.slice(at, (at += size)))
    },
    cancel: onCancel,
  })
}

describe("readNdjson", () => {
  it("puts values together from pieces of any size", async () => {
    const values = [{ text: "Café 😀\nnew line" }, { text: "" }, { done: true }]
    const text = values.map((v) => JSON.stringify(v) + "\n").join("")
    for (const size of [1, 2, 3, 7, 1000]) {
      expect(await Array.fromAsync(readNdjson(bodyOf(text, size)))).toEqual(values)
    }
  })

  it("takes a last line without a line break, and skips empty ones", async () => {
    expect(await Array.fromAsync(readNdjson(bodyOf("1\n\n2", 2)))).toEqual([1, 2])
    expect(await Array.fromAsync(readNdjson(bodyOf("", 1)))).toEqual([])
  })

  it("fails on a line cut in half", async () => {
    await expect(Array.fromAsync(readNdjson(bodyOf('{"a":1}\n{"a"', 4)))).rejects.toThrow()
  })

  it("cancels the body when the reader stops early", async () => {
    const cancelled = vi.fn()
    for await (const value of readNdjson(bodyOf("1\n2\n3\n", 2, cancelled))) {
      expect(value).toBe(1)
      break
    }
    expect(cancelled).toHaveBeenCalledOnce()
  })
})

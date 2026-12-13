/**
 * Whether the WebSocket is connected, readable outside React (query options)
 * and inside it (useSyncExternalStore).
 */
let connected = false
const listeners = new Set<() => void>()

export const realtimeStatus = {
  get: () => connected,
  set(value: boolean) {
    if (value === connected) return
    connected = value
    listeners.forEach((listener) => listener())
  },
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}

/**
 * Open ticket pages update from WebSocket events. While the socket is down,
 * they fall back to polling, so nothing goes stale for long.
 */
export const fallbackPolling = () => (connected ? false : 30_000)

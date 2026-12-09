import { fetch as streamFetch } from "expo/fetch"
import { ApiError, apiServer, baseHeaders } from "./api"
import { markOffline } from "./net"

export type SSEEvent = { event: string | undefined; data: string }

/** One block of a server-sent stream: its `event:` name and its `data:` lines joined. */
const parse = (block: string): SSEEvent => {
  const lines = block.split("\n")
  return { event: lines.find((l) => l.startsWith("event:"))?.slice(6).trim(), data: lines.filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n") }
}

/**
 * Open a server-sent stream from our own server (`path` after /api/v1) with the headers every request carries (src/api.ts baseHeaders), and hand each event to `onEvent` as it arrives;
 * `onEvent` returns false to stop reading; `onOpen` is called once the server has accepted it. Read with expo/fetch; where this build cannot read a stream, it throws, or with `whole`
 * (an answer that ends by itself) the whole answer is read at the end and its events handled then.
 * A refusal throws ApiError with the server's reason; no connection at all throws ApiError 0 (the caller decides whether that means the phone is offline). Resolves when the stream ends.
 */
export async function readSSE(path: string, init: { method?: string; body?: string; headers?: Record<string, string>; signal?: AbortSignal; onOpen?: () => void; whole?: boolean }, onEvent: (e: SSEEvent) => boolean | void): Promise<void> {
  const headers = { ...(await baseHeaders()), Accept: "text/event-stream", ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers }
  let res: Awaited<ReturnType<typeof streamFetch>>
  try {
    res = await streamFetch(`${apiServer()}${path}`, { method: init.method ?? "GET", headers, body: init.body, signal: init.signal })
  } catch (e) {
    if (init.signal?.aborted) throw e
    throw new ApiError(0, "Can't reach TradeZournal. Check your connection.")
  }
  markOffline(false)  // any answer at all means we are connected
  if (!res.ok) {
    let msg = `Something went wrong (${res.status}).`
    try { const j = (await res.json()) as { detail?: unknown }; if (typeof j.detail === "string") msg = j.detail } catch { /* not JSON */ }
    throw new ApiError(res.status, msg)
  }
  init.onOpen?.()
  let stop = false
  const eat = (buf: string, final: boolean) => {
    let at: number
    while (!stop && (at = buf.indexOf("\n\n")) >= 0) {
      const e = parse(buf.slice(0, at))
      buf = buf.slice(at + 2)
      if (onEvent(e) === false) stop = true
    }
    if (final && !stop && buf.trim()) { onEvent(parse(buf)); buf = "" }
    return buf
  }
  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader()
    const dec = new TextDecoder()
    let buf = ""
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buf = eat(buf + dec.decode(value, { stream: true }), false)
      if (stop) { try { void reader.cancel().catch(() => {}) } catch { /* already closed */ } return }
    }
    eat(buf, true)
  } else if (init.whole) {
    eat(await res.text(), true)
  } else {
    throw new Error("This build cannot read a stream.")
  }
}

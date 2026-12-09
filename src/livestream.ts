import { useFocusEffect } from "expo-router"
import { useCallback, useState } from "react"
import type { LiveView } from "./api"
import { useAppActive } from "./hooks"
import { readSSE } from "./sse"

/**
 * An account's open trades pushed as they change: the server relays the broker's own live updates (the same stream the website's Watch live uses), so a price or the floating profit moves the moment the broker
 * sends it, instead of at the next look every few seconds. `streaming` is true while it is flowing; the screen asks the old way (a look every few seconds) whenever it is not, so a refused or dropped stream costs
 * nothing but speed. It is opened only while the screen is in front and the app is open, and closed after that, so the account is not kept hot for nobody.
 */
export function useLiveStream(id: number | null) {
  const [view, setView] = useState<LiveView | null>(null)
  const [streaming, setStreaming] = useState(false)
  const active = useAppActive()
  useFocusEffect(useCallback(() => {
    if (id === null || !active) return
    let alive = true
    let abort: AbortController | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let wait = 2000
    const open = async () => {
      abort = new AbortController()
      let ended = false  // the server ended it on purpose (nothing open for a while, or a reason given): do not hammer it
      try {
        await readSSE(`/accounts/${id}/live/stream`, { signal: abort.signal }, ({ event, data }) => {
          if (!alive) return false
          if (event === "live" && data) {
            try {
              const { closed_tickets: _closed, streamed: _streamed, ...v } = JSON.parse(data) as LiveView & { closed_tickets?: string[]; streamed?: boolean }
              setView(v); setStreaming(true); wait = 2000
            } catch { /* a half message: the next one fixes it */ }
          } else if (event === "idle" || event === "error") { ended = true; return false }
        })
      } catch { /* dropped or refused: fall back to asking, and try the stream again */ }
      if (!alive) return
      setStreaming(false)
      if (ended) return  // the screen's own looks say why (or that nothing is open)
      retry = setTimeout(() => { if (alive) void open() }, wait)
      wait = Math.min(wait * 2, 20_000)
    }
    void open()
    return () => { alive = false; abort?.abort(); if (retry) clearTimeout(retry); setStreaming(false) }
  }, [id, active]))
  return { view: streaming ? view : null, streaming }
}

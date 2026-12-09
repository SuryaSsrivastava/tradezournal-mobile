import { useEffect, useRef, useState } from "react"
import { api, type Candle } from "./api"
import { useActive } from "./hooks"
import { readSSE } from "./sse"

export const TIMEFRAMES = ["1m", "5m", "15m", "1h", "4h", "1d"] as const
export const FAST: readonly Frame[] = ["1m", "5m"]  // the plan's switch: Elite (or an admin) only
export type Frame = (typeof TIMEFRAMES)[number]
const MINUTES: Record<Frame, number> = { "1m": 1, "5m": 5, "15m": 15, "1h": 60, "4h": 240, "1d": 1440 }
const KEEP = 6000  // the newest this many bars are kept as older ones are paged in
const CHUNK = 300  // bars asked for in one go when paging back
const MAX_SPAN = 390 * 86_400_000  // the server refuses a range over 400 days

export type Feed = { candles: Candle[]; status: "loading" | "live" | "delayed" | "error"; error: string | null; reload: () => void; older: () => void; loadingMore: boolean; exhausted: boolean }

/** Merge newer bars into the list: a bar with a known time replaces it (the forming one moves), a newer one is added. */
const merge = (have: Candle[], bars: Candle[]) => {
  if (bars.length === 0) return have
  const by = new Map(have.map((c) => [c.time, c]))
  for (const b of bars) by.set(b.time, b)
  return [...by.values()].sort((a, b) => a.time - b.time).slice(-KEEP)
}

/**
 * Candles for a chart: the history from the server (/market/candles), then the forming candle streamed from our own server (/prices/stream, the price hub). The phone never talks to a
 * price provider itself. When the stream cannot be opened or drops, the newest candles are asked for every few seconds instead and the status says "delayed". The live part runs only
 * while the chart's screen is in front and the app is open.
 */
export function useCandles(symbol: string, frame: Frame): Feed {
  const [candles, setCandles] = useState<Candle[]>([])
  const [status, setStatus] = useState<Feed["status"]>("loading")
  const [error, setError] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  const have = useRef<Candle[]>([])
  const [loadingMore, setLoadingMore] = useState(false)
  const [exhausted, setExhausted] = useState(false)
  const gen = useRef(0)  // changes with the market and timeframe, so a late answer for the previous one is dropped
  const reach = useRef(0)  // the oldest moment (ms) asked for so far
  const empties = useRef(0)  // pieces in a row that came back empty: weekends and holidays have none, the start of the history ends it
  const busy = useRef(false)

  const active = useActive()
  const [ready, setReady] = useState(0)  // the market and timeframe (gen) whose history is in: the live part starts after it
  const liveFor = useRef(0)

  // the history, once for each market and timeframe
  useEffect(() => {
    let alive = true
    have.current = []; setCandles([]); setStatus("loading"); setError(null); setReady(0)
    gen.current += 1; reach.current = 0; empties.current = 0; busy.current = false; setExhausted(false); setLoadingMore(false)
    const g = gen.current
    const now = new Date()
    api.candles(symbol, frame, new Date(now.getTime() - MINUTES[frame] * 60_000 * 300), now, 300)
      .then((c) => { if (!alive) return; reach.current = c.length ? c[0].time * 1000 : now.getTime() - MINUTES[frame] * 60_000 * 300; have.current = merge(have.current, c); setCandles(have.current); setReady(g) })
      .catch((e) => { if (alive) { setError(e instanceof Error ? e.message : "Could not load the chart."); setStatus("error") } })
    return () => { alive = false }
  }, [symbol, frame, nonce])

  // the forming candle, only while the chart is in front and the app is open: the tab stays mounted behind the others, and nothing is streamed or asked for then
  useEffect(() => {
    if (!active || ready === 0 || ready !== gen.current) return
    let alive = true
    let poll: ReturnType<typeof setInterval> | undefined
    let abort: AbortController | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    const put = (bars: Candle[]) => { if (alive) { have.current = merge(have.current, bars); setCandles(have.current) } }
    const recent = () => { const now = new Date(); return api.candles(symbol, frame, new Date(now.getTime() - MINUTES[frame] * 60_000 * 120), now, 120) }
    if (liveFor.current === ready) recent().then(put).catch(() => {})  // back after a while away: the bars missed meanwhile
    liveFor.current = ready

    const startPolling = () => {
      if (poll || !alive) return
      setStatus("delayed")
      poll = setInterval(() => { recent().then(put).catch(() => {}) }, 5000)
    }
    const stream = async () => {
      abort = new AbortController()
      try {
        await readSSE(`/prices/stream?${new URLSearchParams({ symbol, timeframe: frame })}`, { signal: abort.signal, onOpen: () => { if (alive) setStatus("live") } }, ({ data }) => {
          if (!alive) return false
          if (!data) return
          try { const m = JSON.parse(data) as { bars?: Candle[] }; if (m.bars) put(m.bars) } catch { /* a half message: the next one fixes it */ }
        })
      } catch { /* dropped or refused: fall through to polling and try the stream again */ }
      if (!alive) return
      startPolling()
      retry = setTimeout(() => { if (alive) { if (poll) { clearInterval(poll); poll = undefined } void stream() } }, 8000)
    }
    void stream()
    return () => { alive = false; abort?.abort(); if (poll) clearInterval(poll); if (retry) clearTimeout(retry) }
  }, [active, ready, symbol, frame])

  /** Older candles: one more piece back from the oldest held. Asked for when the chart is dragged near its left edge. */
  const older = () => {
    if (busy.current || exhausted || reach.current === 0) return
    const g = gen.current
    const end = reach.current
    const start = end - Math.min(MAX_SPAN, MINUTES[frame] * 60_000 * CHUNK * 1.4)
    busy.current = true; setLoadingMore(true)
    api.candles(symbol, frame, new Date(start), new Date(end), CHUNK + 50)
      .then((c) => {
        if (g !== gen.current) return
        reach.current = start
        empties.current = c.length === 0 ? empties.current + 1 : 0
        if (c.length) { have.current = merge(have.current, c); setCandles(have.current) }
        if (empties.current >= 6) setExhausted(true)
      })
      .catch(() => { /* asked for again the next time the left edge is reached */ })
      .finally(() => { if (g === gen.current) { busy.current = false; setLoadingMore(false) } })
  }

  return { candles, status, error, reload: () => setNonce((n) => n + 1), older, loadingMore, exhausted }
}

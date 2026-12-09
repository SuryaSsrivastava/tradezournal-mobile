import { useFocusEffect, useIsFocused } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { AppState } from "react-native"
import { api, ApiError, type Account } from "./api"
import { fetchQuery, peekQuery, seedQuery, subscribeQuery } from "./query"
import { read, write } from "./store"

const STALE = 30_000  // how long a shared answer is good for before a screen coming into view asks again

type LoadOpts = {
  /** Ask again this often (ms) while the screen is in front and the app is open. */
  every?: number
  deps?: unknown[]
  /** Save the answer on the phone under this name, and show the saved one while the real one is on its way (or when there is no connection). It is also the name the answer is shared under, unless `key` is given. */
  cache?: string
  /** Share the answer under this name with every other screen that asks for the same thing (src/query.ts). Whatever the request depends on goes into the name. */
  key?: string
  /** How old (ms) a shared answer may be when the screen comes into view before it is asked for again. */
  stale?: number
}

/**
 * Load something from the API when a screen opens, let the member pull to refresh, and (optionally) keep it fresh while the screen is in front and the app is open.
 * Nothing is requested while the app is in the background. With a `key` (or `cache`) the answer is shared: a screen shows what is held at once and asks again only when it is old
 * (pull to refresh always asks).
 */
export function useLoad<T>(fetcher: () => Promise<T>, opts: LoadOpts = {}) {
  const key = opts.key ?? opts.cache
  const [held] = useState(() => (key ? peekQuery<T>(key) : null))
  const [data, setData] = useState<T | null>(held ? held.data : null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [loaded, setLoaded] = useState(!!held)
  const fetchRef = useRef(fetcher)
  fetchRef.current = fetcher
  const alive = useRef(true)
  const fresh = useRef(!!held && held.at > 0)  // a real answer has arrived: a saved copy must not replace it
  const have = useRef(!!held)
  const cacheKey = opts.cache
  const keyRef = useRef(key)
  keyRef.current = key
  const persistRef = useRef(cacheKey)
  persistRef.current = cacheKey
  const stale = opts.stale ?? STALE

  useEffect(() => {  // what any screen loads under the same name shows here too
    if (!key) return
    const now = peekQuery<T>(key)
    if (now) { setData(now.data); have.current = true; fresh.current = now.at > 0; setLoaded(true) }
    return subscribeQuery(key, (d) => { if (alive.current) { fresh.current = true; have.current = true; setData(d as T); setError(null); setLoaded(true) } })
  }, [key])
  useEffect(() => {  // show the last saved copy at once, while the real answer is on its way (or when there is no connection)
    if (!cacheKey || fresh.current) return
    void read<T>(cacheKey).then((c) => {
      if (!alive.current || c === null || fresh.current) return
      setData(c); have.current = true; setLoaded(true)
      if (keyRef.current) seedQuery(keyRef.current, c)  // and on any other screen that opens before the real answer arrives
    })
  }, [cacheKey])
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  /** `maxAge` 0 always asks the server; otherwise a shared answer younger than that is used as it is. */
  const run = useCallback(async (maxAge = 0) => {
    const k = keyRef.current
    try {
      const d = k ? await fetchQuery(k, () => fetchRef.current(), maxAge, persistRef.current) : await fetchRef.current()
      if (alive.current) { fresh.current = true; have.current = true; setData(d); setError(null) }
      if (!k && persistRef.current) void write(persistRef.current, d)
    } catch (e) {
      const offlineWithCopy = e instanceof ApiError && e.status === 0 && have.current  // the banner says so: no need for an error on top of saved data
      if (alive.current && !offlineWithCopy && !(e instanceof ApiError && e.status === 401)) setError(e instanceof Error ? e.message : "Something went wrong.")
    } finally {
      if (alive.current) setLoaded(true)
    }
  }, [])

  const depKey = JSON.stringify(opts.deps ?? [])
  useFocusEffect(useCallback(() => {
    void run(key ? stale : 0)
    if (!opts.every) return
    const every = opts.every
    const t = setInterval(() => { if (AppState.currentState === "active") void run(key ? Math.min(stale, every / 2) : 0) }, every)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, opts.every, depKey, key, stale]))

  const refresh = useCallback(async () => { setRefreshing(true); await run(0); setRefreshing(false) }, [run])
  const reload = useCallback(() => run(0), [run])
  return { data, error, loaded, refreshing, refresh, reload }
}

/** Whether the app is in front (not in the background, and the phone not locked). */
export function useAppActive() {
  const [active, setActive] = useState(AppState.currentState === "active")
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setActive(s === "active"))
    return () => sub.remove()
  }, [])
  return active
}

/** Whether this screen is the one in front and the app is open. Anything that moves or asks by itself stops when it is not: the tabs stay mounted behind the one shown. */
export function useActive() {
  const focused = useIsFocused()
  const app = useAppActive()
  return focused && app
}

/**
 * How many trades each account has. The server gives it with each account (`trade_count`); from a server older than that, the trades themselves are loaded and counted here.
 * Null for an account while it is not known.
 */
export function useTradeCounts(accounts: Account[] | null) {
  const need = !!accounts && accounts.some((a) => typeof a.trade_count !== "number")
  const trades = useLoad(() => (need ? api.journalTrades(1000) : Promise.resolve(null)), { deps: [need] })
  const of = (id: number): number | null => {
    const a = accounts?.find((x) => x.id === id)
    if (a && typeof a.trade_count === "number") return a.trade_count
    return trades.data ? trades.data.filter((t) => t.account_id === id).length : null
  }
  /** After the trades changed: only needed (and only asks) when the counts come from the trades themselves; otherwise reloading the accounts does it. */
  const refresh = async () => { if (need) await trades.refresh() }
  return { of, refresh }
}

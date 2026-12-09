import { write } from "./store"

/**
 * What the app has loaded this run, by name ("accounts", "trades500"...), so a screen that opens shows what another screen already has at once, and asks the server again only when that is
 * older than a little while (useLoad's `stale`). Two screens asking for the same thing at the same moment share one request. A change sent to the server (any request that is not a plain
 * read, see src/api.ts) marks everything old, so the next screen that comes into view asks again, as it always did. Wiped when the member signs in or out.
 */
type Entry = { data: unknown; at: number; seq: number; inflight: Promise<unknown> | null; listeners: Set<(d: unknown) => void> }
const entries = new Map<string, Entry>()
let epoch = 0  // bumped by clearQueries: an answer meant for the previous member is dropped
let counter = 0

const entry = (key: string): Entry => {
  let e = entries.get(key)
  if (!e) { e = { data: undefined, at: -1, seq: 0, inflight: null, listeners: new Set() }; entries.set(key, e) }
  return e
}

/** What is held for `key` and when it arrived (0 for a saved copy from an earlier run: shown, but asked for again), or null when nothing is. */
export function peekQuery<T>(key: string): { data: T; at: number } | null {
  const e = entries.get(key)
  return e && e.at >= 0 ? { data: e.data as T, at: e.at } : null
}

/** Be told whenever `key` gets a new answer (from any screen). */
export function subscribeQuery(key: string, fn: (d: unknown) => void): () => void {
  const e = entry(key)
  e.listeners.add(fn)
  return () => { e.listeners.delete(fn) }
}

function put(key: string, data: unknown, at: number, seq: number) {
  const e = entry(key)
  if (seq < e.seq) return  // an older request that answered late: the newer answer stays
  e.data = data; e.at = at; e.seq = seq
  e.listeners.forEach((l) => l(data))
}

/** A saved copy (from the phone's storage) for a key nothing has loaded yet this run: shown by every screen that asks, and fetched again by the first one that opens. */
export function seedQuery(key: string, data: unknown) {
  const e = entry(key)
  if (e.at >= 0 || e.inflight) return
  put(key, data, 0, 0)
}

/**
 * The answer for `key`: the one held when it is younger than `maxAge` ms, the request already on its way when there is one, or else a new request. `maxAge` 0 always asks the server
 * (pull to refresh, or after a change). `persist` also saves the answer on the phone under that name, for when there is no connection.
 */
export function fetchQuery<T>(key: string, fetcher: () => Promise<T>, maxAge: number, persist?: string): Promise<T> {
  const e = entry(key)
  if (maxAge > 0 && e.at > 0 && Date.now() - e.at < maxAge) return Promise.resolve(e.data as T)
  if (maxAge > 0 && e.inflight) return e.inflight as Promise<T>
  const seq = ++counter, ep = epoch
  const p = fetcher().then((d) => {
    if (ep === epoch) { put(key, d, Date.now(), seq); if (persist) void write(persist, d) }
    return d
  })
  e.inflight = p
  const done = () => { if (e.inflight === p) e.inflight = null }
  p.then(done, done)
  return p
}

/** Something changed on the server: every answer held is now old, and is asked for again the next time a screen with it comes into view (it is still shown meanwhile). */
export function markAllStale() {
  entries.forEach((e) => { if (e.at > 0) e.at = 1 })
}

/** Another member (or none): nothing held may be shown. */
export function clearQueries() {
  epoch += 1
  entries.forEach((e) => { e.data = undefined; e.at = -1; e.inflight = null })
}

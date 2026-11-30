import { fetch as streamFetch } from "expo/fetch"
import { ApiError, apiServer, baseHeaders, request } from "./api"
import { markOffline } from "./net"
import { read, write } from "./store"

// ---- the AI agent: sessions (conversations) about the member's own trading, answered on the server with tools ---------------------------------------------------------------------

export type AgentScope = { start?: string | null; end?: string | null; accounts: string[]; mode: "real" | "backtest" }
export type AgentStep = { tool: string; label: string }
export type AgentBlock = { type: string; title?: string; [k: string]: unknown }
export type AgentMeta = { suggestions?: string[]; credits?: number }
export type AgentMessage = { id: number; role: "user" | "assistant"; text: string; blocks: AgentBlock[]; steps: AgentStep[]; meta?: AgentMeta; created_at: string }
export type AgentSessionRow = { id: number; title: string; scope: AgentScope; created_at: string; updated_at: string }
export type AgentSession = AgentSessionRow & { messages: AgentMessage[] }
export type AskHandlers = { step?: (s: AgentStep) => void; block?: (b: AgentBlock) => void; answer?: (text: string) => void; error?: (message: string) => void; meta?: (m: AgentMeta) => void }

export const agentApi = {
  sessions: () => request<AgentSessionRow[]>("/agents/sessions"),
  session: (id: number) => request<AgentSession>(`/agents/sessions/${id}`),
  create: () => request<AgentSession>("/agents/sessions", { method: "POST", body: JSON.stringify({ scope: { accounts: [], mode: "real" } }) }),
  remove: (id: number) => request<void>(`/agents/sessions/${id}`, { method: "DELETE" }),
}

/** One server-sent event of an answer, passed to the matching handler. Returns the `done` event's message ids when it is that one. */
function handle(raw: string, on: AskHandlers): { message_id: number } | null {
  const data = raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n")
  if (!data) return null
  let ev: Record<string, unknown>
  try { ev = JSON.parse(data) as Record<string, unknown> } catch { return null }
  if (ev.type === "step") on.step?.({ tool: String(ev.tool ?? ""), label: String(ev.label ?? "") })
  else if (ev.type === "block") on.block?.(ev.block as AgentBlock)
  else if (ev.type === "answer") on.answer?.(String(ev.text ?? ""))
  else if (ev.type === "error") on.error?.(String(ev.message ?? "Something went wrong."))
  else if (ev.type === "meta") on.meta?.({ suggestions: ev.suggestions as string[] | undefined })
  else if (ev.type === "done") { on.meta?.({ credits: typeof ev.credits === "number" ? ev.credits : undefined }); return { message_id: Number(ev.message_id) } }
  return null
}

/**
 * Ask the agent in a session. Its work arrives as it happens (each tool it calls, each table or card, then the written answer), read from the stream with expo/fetch; when this build
 * cannot read a stream, the whole reply is read at the end and its events are handled then.
 */
export async function agentAsk(id: number, text: string, on: AskHandlers, signal?: AbortSignal): Promise<{ message_id: number } | null> {
  const headers = { ...(await baseHeaders()), Accept: "text/event-stream", "Content-Type": "application/json" }
  let res: Awaited<ReturnType<typeof streamFetch>>
  try {
    res = await streamFetch(`${apiServer()}/agents/sessions/${id}/ask`, { method: "POST", headers, body: JSON.stringify({ text }), signal })
  } catch {
    if (signal?.aborted) return null
    markOffline(true)
    throw new ApiError(0, "Can't reach TradeZournal. Check your connection.")
  }
  markOffline(false)
  if (!res.ok) {
    let msg = `Something went wrong (${res.status}).`
    try { const j = (await res.json()) as { detail?: unknown }; if (typeof j.detail === "string") msg = j.detail } catch { /* not JSON */ }
    throw new ApiError(res.status, msg)
  }
  let done: { message_id: number } | null = null
  const eat = (buf: string, final: boolean) => {
    let at: number
    while ((at = buf.indexOf("\n\n")) >= 0) {
      const r = handle(buf.slice(0, at), on)
      if (r) done = r
      buf = buf.slice(at + 2)
    }
    if (final && buf.trim()) { const r = handle(buf, on); if (r) done = r; buf = "" }
    return buf
  }
  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader()
    const dec = new TextDecoder()
    let buf = ""
    for (;;) {
      const { done: end, value } = await reader.read()
      if (end) break
      buf = eat(buf + dec.decode(value, { stream: true }), false)
    }
    eat(buf, true)
  } else {
    eat(await res.text(), true)
  }
  return done
}

/** The session each trade's "Ask the agent" question went to, so asking again about the same trade continues it. */
const TRADE_KEY = "agentTradeSessions"
export async function tradeSession(tradeId: number): Promise<number | null> {
  const m = (await read<Record<string, number>>(TRADE_KEY)) ?? {}
  return m[String(tradeId)] ?? null
}
export async function rememberTradeSession(tradeId: number, sessionId: number | null): Promise<void> {
  const m = (await read<Record<string, number>>(TRADE_KEY)) ?? {}
  if (sessionId == null) delete m[String(tradeId)]
  else m[String(tradeId)] = sessionId
  const keys = Object.keys(m)
  if (keys.length > 200) keys.slice(0, keys.length - 200).forEach((k) => delete m[k])  // the oldest go first
  await write(TRADE_KEY, m)
}

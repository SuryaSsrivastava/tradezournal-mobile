import { ApiError, request } from "./api"
import { markOffline } from "./net"
import { markAllStale } from "./query"
import { readSSE } from "./sse"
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
function handle(data: string, on: AskHandlers): { message_id: number } | null {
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
 * Ask the agent in a session. Its work arrives as it happens (each tool it calls, each table or card, then the written answer), read from the stream (src/sse.ts); when this build
 * cannot read a stream, the whole reply is read at the end and its events are handled then.
 */
export async function agentAsk(id: number, text: string, on: AskHandlers, signal?: AbortSignal): Promise<{ message_id: number } | null> {
  let done: { message_id: number } | null = null
  try {
    await readSSE(`/agents/sessions/${id}/ask`, { method: "POST", body: JSON.stringify({ text }), signal, whole: true }, (e) => { const r = handle(e.data, on); if (r) done = r })
  } catch (e) {
    if (signal?.aborted) return null
    if (e instanceof ApiError && e.status === 0) markOffline(true)
    throw e
  }
  markAllStale()  // the session list is in a new order, and the answer may have used credits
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

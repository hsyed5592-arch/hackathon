import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  Loader2,
  RotateCcw,
  Send,
  User,
} from 'lucide-react';
import { type FormEvent, Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import type { ChatMessageEntry, OrderRecord } from '../types/api';
import { ApiError, postChat } from '../lib/api';
import { formatTimeShort, sanitizeUrl } from '../lib/format';

interface ChatViewProps {
  orders: OrderRecord[];
  initialPrompt?: string | null;
  onPromptConsumed?: () => void;
}

const STARTER_PROMPTS = [
  'Is the Ceramic Mug currently in stock and eligible for COD?',
  'Check Cash on Delivery eligibility for our keypad items.',
  'What is the status of order ORD-9001?',
  'How do I request a refund for a damaged delivery?',
];

function renderInlineMarkdown(text: string): ReactNode[] {
  // Safe React-node rendering: handles **bold**, `code`, and http(s) URLs without innerHTML.
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s)]+)/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-50">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[12px] text-blue-200"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('http://') || part.startsWith('https://')) {
      const safe = sanitizeUrl(part);
      if (safe) {
        return (
          <a
            key={idx}
            href={safe}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-blue-400 underline decoration-blue-400/50 underline-offset-2 hover:text-blue-300"
          >
            <span>{part}</span>
            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </a>
        );
      }
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function RichText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={i} className="h-1" />;
        }
        if (/^[-*•]\s+/.test(trimmed)) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-500" aria-hidden="true" />
              <span>{renderInlineMarkdown(trimmed.replace(/^[-*•]\s+/, ''))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineMarkdown(line)}</p>;
      })}
    </div>
  );
}

export function ChatView({ orders, initialPrompt, onPromptConsumed }: ChatViewProps) {
  const [messages, setMessages] = useState<ChatMessageEntry[]>([]);
  const [input, setInput] = useState('');
  const [orderId, setOrderId] = useState<string>('');
  const [channel, setChannel] = useState<string>('web_chat');
  const [threadId, setThreadId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading]);

  useEffect(() => {
    if (initialPrompt) {
      setInput(initialPrompt);
      onPromptConsumed?.();
    }
  }, [initialPrompt, onPromptConsumed]);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const userEntry: ChatMessageEntry = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
      order_id: orderId || null,
      channel,
    };

    setMessages((prev) => [...prev, userEntry]);
    setInput('');
    setLoading(true);

    try {
      const response = await postChat({
        message: trimmed,
        order_id: orderId.trim() || null,
        channel,
        thread_id: threadId,
      });

      if (response.thread_id) {
        setThreadId(response.thread_id);
      }

      const assistantEntry: ChatMessageEntry = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: response.reply,
        timestamp: response.timestamp || new Date().toISOString(),
        order_id: response.order_id,
        channel: response.channel || channel,
        actions_taken: response.actions_taken,
        suggested_followups: response.suggested_followups,
        model_used: response.model_used,
        trace: response.trace,
        raw: response.raw,
      };

      setMessages((prev) => [...prev, assistantEntry]);
    } catch (err) {
      const errMsg =
        err instanceof ApiError
          ? err.message
          : 'Could not reach the support agent. Please try again.';
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'error',
          content: errMsg,
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  function handleReset() {
    setMessages([]);
    setThreadId(null);
    setInput('');
  }

  return (
    <section className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-slate-800/80 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium tracking-wide text-blue-400">
            Support & Sales Chat
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
            Customer assistant
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Ask about live stock, Cash on Delivery eligibility, or order status via <code className="font-mono text-xs text-slate-300">POST /chat</code>.
          </p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-2 self-start rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer sm:self-auto"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>New Thread</span>
        </button>
      </div>

      {/* Chat container */}
      <div className="mt-6 flex h-[600px] flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#0F172A]">
        {/* Context toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 bg-slate-900/70 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-slate-400">
              <span>Order context</span>
              <select
                value={orderId}
                onChange={(e) => setOrderId(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
              >
                <option value="">None</option>
                {orders.map((o) => (
                  <option key={o.order_id} value={o.order_id}>
                    {o.order_id}
                  </option>
                ))}
                {!orders.some((o) => o.order_id === 'ORD-9001') && (
                  <option value="ORD-9001">ORD-9001</option>
                )}
                {!orders.some((o) => o.order_id === 'ORD-9002') && (
                  <option value="ORD-9002">ORD-9002</option>
                )}
                {!orders.some((o) => o.order_id === 'ORD-9003') && (
                  <option value="ORD-9003">ORD-9003</option>
                )}
              </select>
            </label>

            <label className="flex items-center gap-2 text-slate-400">
              <span>Channel</span>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
              >
                <option value="web_chat">Web Chat</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
              </select>
            </label>
          </div>

          {threadId && (
            <span className="font-mono text-[11px] text-slate-500 truncate max-w-[200px]">
              Thread: {threadId}
            </span>
          )}
        </div>

        {/* Message feed */}
        <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 space-y-5">
          {messages.length === 0 && (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-700 bg-slate-900 text-blue-400">
                <Bot className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="mt-4 font-display text-base font-semibold text-slate-100">
                How can we help today?
              </h2>
              <p className="mt-1 max-w-md text-xs text-slate-400">
                Ask about product availability, COD eligibility, delivery timelines, or order issues.
              </p>
              <div className="mt-6 grid w-full max-w-xl grid-cols-1 gap-2 sm:grid-cols-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(prompt)}
                    className="rounded-lg border border-slate-800 bg-slate-900/80 px-3.5 py-2.5 text-left text-xs text-slate-300 hover:border-blue-500/40 hover:bg-blue-500/10 hover:text-slate-100 transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end gap-3">
                  <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-blue-600 px-4 py-3 text-sm text-white">
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                    <div className="mt-1.5 flex items-center justify-end gap-2 text-[11px] text-blue-100/75 tabular-nums">
                      {msg.order_id && <span className="font-mono">{msg.order_id}</span>}
                      <span>{formatTimeShort(msg.timestamp)}</span>
                    </div>
                  </div>
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-800 text-slate-300">
                    <User className="h-4 w-4" aria-hidden="true" />
                  </div>
                </div>
              );
            }

            if (msg.role === 'error') {
              return (
                <div key={msg.id} className="flex items-start gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-400">
                    <AlertCircle className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="max-w-[82%] rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
                    {msg.content}
                  </div>
                </div>
              );
            }

            return (
              <div key={msg.id} className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-700 bg-slate-900 text-blue-400">
                  <Bot className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="max-w-[85%] space-y-2.5">
                  <div className="rounded-2xl rounded-tl-sm border border-slate-800 bg-slate-900/90 px-4 py-3 text-slate-200">
                    <RichText text={msg.content} />
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 tabular-nums">
                      <span>{formatTimeShort(msg.timestamp)}</span>
                      {msg.model_used && <span className="font-mono">{msg.model_used}</span>}
                    </div>
                  </div>

                  {msg.actions_taken && msg.actions_taken.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {msg.actions_taken.map((act, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300"
                        >
                          <span className="font-mono text-blue-300">{act.action}</span>
                          {act.result && <span className="text-slate-400">· {act.result}</span>}
                        </span>
                      ))}
                    </div>
                  )}

                  {msg.suggested_followups && msg.suggested_followups.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {msg.suggested_followups.map((followup) => (
                        <button
                          key={followup}
                          type="button"
                          onClick={() => void sendMessage(followup)}
                          disabled={loading}
                          className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-300 hover:border-blue-500/40 hover:text-blue-200 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {followup}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-700 bg-slate-900 text-blue-400">
                <Bot className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="inline-flex items-center gap-2 rounded-2xl rounded-tl-sm border border-slate-800 bg-slate-900 px-4 py-3 text-xs text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-400" aria-hidden="true" />
                <span>Checking live inventory & policy…</span>
              </div>
            </div>
          )}

          <div ref={endRef} />
        </div>

        {/* Input bar */}
        <form
          onSubmit={handleSubmit}
          className="border-t border-slate-800 bg-slate-900/70 p-3 sm:p-4"
        >
          <div className="flex items-center gap-2.5">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about stock, COD eligibility, or an order…"
              disabled={loading}
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}

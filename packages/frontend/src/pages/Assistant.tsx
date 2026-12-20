import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Bot, Database, Send, Sparkles, TriangleAlert } from 'lucide-react';
import type { AssistantAnswer, CommitmentView } from '@promisegraph/shared';
import { api } from '../lib/api';
import { useMe, useSystem } from '../lib/hooks';
import { Badge, Button, Card, MiniMarkdown, ProviderBadge, Spinner, Textarea, cx } from '../components/ui';
import { CommitmentDrawer, CommitmentRow } from '../components/commitments';

const SUGGESTIONS = [
  'What did I promise John?',
  'Which commitments are overdue?',
  'What should I complete this week?',
  'Which project has the most outstanding commitments?',
  'Show all commitments made by Alex',
  'Which deadlines are approaching?',
];

interface Turn {
  id: number;
  question: string;
  answer?: AssistantAnswer;
  error?: string;
}

function References({ refs, onOpen }: { refs: CommitmentView[]; onOpen: (c: CommitmentView) => void }) {
  if (!refs.length) return null;
  return (
    <div className="mt-4 overflow-hidden rounded-lg border border-zinc-200">
      <p className="flex items-center gap-1.5 border-b border-zinc-100 bg-zinc-50 px-3 py-1.5 text-[11px] font-medium uppercase tracking-wide text-zinc-500">
        <Database className="size-3" /> Supporting records ({refs.length})
      </p>
      <div className="divide-y divide-zinc-100">
        {refs.map((c) => (
          <CommitmentRow key={c.commitmentId} c={c} onOpen={onOpen} compact />
        ))}
      </div>
    </div>
  );
}

export function Assistant() {
  const { data: system } = useSystem();
  const { data: me } = useMe();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [open, setOpen] = useState<CommitmentView | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const ask = useMutation({
    mutationFn: (q: string) => api.ask(q),
  });

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns]);

  const submit = (q: string) => {
    const question = q.trim();
    if (!question || ask.isPending) return;
    const id = Date.now();
    setTurns((t) => [...t, { id, question }]);
    setInput('');
    ask.mutate(question, {
      onSuccess: (answer) => setTurns((t) => t.map((x) => (x.id === id ? { ...x, answer } : x))),
      onError: (e: Error) => setTurns((t) => t.map((x) => (x.id === id ? { ...x, error: e.message } : x))),
    });
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col" style={{ minHeight: 'calc(100vh - 140px)' }}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Ask about your commitments</h2>
          <p className="mt-1 text-sm text-zinc-500">Answers are grounded in your stored records — every answer shows the records it used.</p>
        </div>
        {system && <ProviderBadge provider={system.aiProvider} modelId={system.modelId} />}
      </div>
      {!me?.settings.displayName && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>
            To answer “what did <em>I</em> promise”, set the name you use in conversations in{' '}
            <Link to="/app/settings" className="font-medium underline">
              Settings
            </Link>
            .
          </span>
        </div>
      )}

      <div className="flex-1 space-y-6">
        {turns.length === 0 && (
          <Card className="p-8 text-center">
            <div className="mx-auto flex size-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <Sparkles className="size-5" />
            </div>
            <p className="mt-3 text-sm font-semibold">What would you like to know?</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => submit(s)} className="rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-[13px] text-zinc-700 shadow-sm transition hover:border-brand-300 hover:text-brand-700">
                  {s}
                </button>
              ))}
            </div>
          </Card>
        )}
        {turns.map((t) => (
          <div key={t.id} className="space-y-3 animate-fade-in">
            <div className="flex justify-end">
              <p className="max-w-[80%] rounded-2xl rounded-br-md bg-zinc-900 px-4 py-2.5 text-sm text-white">{t.question}</p>
            </div>
            <div className="flex gap-3">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white">
                <Bot className="size-4" />
              </span>
              <Card className="min-w-0 flex-1 px-4 py-3.5">
                {t.error ? (
                  <p className="text-sm text-rose-700">{t.error}</p>
                ) : !t.answer ? (
                  <div className="flex items-center gap-2 text-sm text-zinc-500">
                    <Spinner /> Searching your commitments…
                  </div>
                ) : (
                  <>
                    <MiniMarkdown text={t.answer.answer} />
                    <References refs={t.answer.references} onOpen={setOpen} />
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                      <ProviderBadge provider={t.answer.provider} modelId={t.answer.modelId} compact />
                      <span>
                        {t.answer.retrieval.matched} of {t.answer.retrieval.total} records matched
                      </span>
                      {t.answer.retrieval.filters.map((f) => (
                        <Badge key={f}>{f}</Badge>
                      ))}
                      <span className="ml-auto">{(t.answer.durationMs / 1000).toFixed(1)}s</span>
                    </div>
                  </>
                )}
              </Card>
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>

      <div className="sticky bottom-0 mt-6 bg-gradient-to-t from-zinc-50 via-zinc-50 pb-2 pt-4">
        {turns.length > 0 && (
          <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
            {SUGGESTIONS.map((s) => (
              <button key={s} onClick={() => submit(s)} disabled={ask.isPending} className="shrink-0 rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-xs text-zinc-600 hover:text-brand-700 disabled:opacity-50">
                {s}
              </button>
            ))}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(input);
          }}
          className="flex items-end gap-2 rounded-xl border border-zinc-200 bg-white p-2 shadow-card focus-within:border-brand-300 focus-within:ring-3 focus-within:ring-brand-100"
        >
          <Textarea
            rows={1}
            value={input}
            maxLength={500}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit(input);
              }
            }}
            placeholder="Ask about promises, people, projects or deadlines…"
            className={cx('min-h-9 resize-none border-0 shadow-none focus:ring-0')}
          />
          <Button type="submit" variant="primary" disabled={!input.trim()} loading={ask.isPending} icon={<Send className="size-4" />}>
            Ask
          </Button>
        </form>
      </div>
      <CommitmentDrawer commitment={open} onClose={() => setOpen(null)} />
    </div>
  );
}

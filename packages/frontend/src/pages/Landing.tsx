import { Link } from 'react-router-dom';
import { ArrowRight, Bot, CalendarClock, CircleAlert, MessageSquareText, Network, Quote, ShieldCheck, Sparkles } from 'lucide-react';
import { Logo } from '../components/layout/Logo';
import { Avatar } from '../components/ui';

const CONVO = [
  ['Alex', 'I’ll finish the payment integration by Friday.'],
  ['John', 'I’ll review the code tomorrow.'],
  ['Sarah', 'I’ll send the final design before Monday.'],
  ['Alex', 'I’ll also fix the authentication issue next Tuesday.'],
];
const CARDS = [
  { person: 'Alex', what: 'Finish the payment integration', due: 'Fri, Dec 18', tone: 'bg-zinc-100 text-zinc-600' },
  { person: 'John', what: 'Review the code', due: 'Sun, Dec 13', tone: 'bg-amber-50 text-amber-700' },
  { person: 'Sarah', what: 'Send the final design', due: 'Sun, Dec 13', tone: 'bg-amber-50 text-amber-700' },
  { person: 'Alex', what: 'Fix the authentication issue', due: 'Tue, Dec 15', tone: 'bg-zinc-100 text-zinc-600' },
];

function HeroVisual() {
  return (
    <div className="relative mx-auto mt-16 max-w-5xl">
      <div className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-4 shadow-pop md:grid-cols-[1fr_auto_1.15fr] md:p-6">
        <div className="rounded-xl bg-zinc-50 p-4">
          <p className="mb-3 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-zinc-400">
            <MessageSquareText className="size-3.5" /> #payments-standup
          </p>
          <div className="space-y-3">
            {CONVO.map(([who, text], i) => (
              <div key={i} className="flex gap-2.5">
                <Avatar name={who} size="sm" />
                <p className="text-[13px] leading-snug text-zinc-700">
                  <span className="font-semibold text-zinc-900">{who}</span> {text}
                </p>
              </div>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-center">
          <span className="flex size-9 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg shadow-brand-600/30 md:rotate-0">
            <Sparkles className="size-4" />
          </span>
        </div>
        <div className="space-y-2">
          <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-zinc-400">4 commitments found</p>
          {CARDS.map((c, i) => (
            <div key={i} className="flex items-center gap-3 rounded-lg border border-zinc-200 bg-white px-3 py-2.5 shadow-card">
              <span className="size-[16px] shrink-0 rounded-full border border-zinc-300" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-zinc-900">{c.what}</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-500">
                  <Avatar name={c.person} size="sm" /> {c.person}
                </p>
              </div>
              <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${c.tone}`}>{c.due}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const FEATURES = [
  {
    icon: Sparkles,
    title: 'Commitment extraction',
    body: 'Amazon Bedrock reads chats, notes and transcripts and returns validated, structured promises — owner, recipient, deadline, project and the exact source sentence.',
  },
  {
    icon: ShieldCheck,
    title: 'Grounded, never invented',
    body: 'Questions, suggestions and hypotheticals are filtered out. Every extraction is checked against the original text, and deadlines are re-verified deterministically.',
  },
  {
    icon: Network,
    title: 'Commitment graph',
    body: 'See who owes what to whom across every project. Click a person, promise or project to trace its connections and spot who is falling behind.',
  },
  {
    icon: CalendarClock,
    title: 'Forgotten-promise detection',
    body: 'A scheduled monitor flags promises that are due soon or overdue — and never marks anything done on your behalf.',
  },
  {
    icon: Bot,
    title: 'Ask your commitments',
    body: '“What did I promise John?” The assistant retrieves your actual records first and cites them under every answer.',
  },
  {
    icon: CircleAlert,
    title: 'Review before saving',
    body: 'Nothing is stored until you confirm it. Edit any field, add what was missed, and see why statements were ignored.',
  },
];

const AWS = ['AWS Amplify', 'Amazon API Gateway', 'AWS Lambda', 'Amazon Bedrock', 'Amazon DynamoDB', 'Amazon S3', 'Amazon EventBridge', 'Amazon Cognito', 'Amazon CloudWatch'];

export function Landing() {
  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-20 border-b border-zinc-100 bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5">
          <Logo />
          <nav className="flex items-center gap-1.5">
            <a href="#how" className="hidden rounded-md px-3 py-1.5 text-sm text-zinc-600 hover:text-zinc-900 md:block">
              How it works
            </a>
            <a href="#features" className="hidden rounded-md px-3 py-1.5 text-sm text-zinc-600 hover:text-zinc-900 md:block">
              Features
            </a>
            <Link to="/signin" className="rounded-lg px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950">
              Sign in
            </Link>
            <Link to="/signup" className="hidden rounded-lg border border-zinc-200 px-3 py-1.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50 sm:inline-flex">
              Sign up
            </Link>
            <Link to="/app" className="ml-1 inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 text-sm font-medium text-white hover:bg-zinc-800">
              Open app <ArrowRight className="size-3.5" />
            </Link>
          </nav>
        </div>
      </header>

      <section className="relative overflow-hidden px-5 pb-20 pt-20">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[480px] bg-[radial-gradient(ellipse_at_top,var(--color-brand-50),transparent_65%)]" />
        <div className="relative mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-600 shadow-sm">
            <span className="size-1.5 rounded-full bg-emerald-500" /> Commitment intelligence, powered by Amazon Bedrock
          </span>
          <h1 className="mt-6 text-4xl font-semibold tracking-tight text-zinc-950 sm:text-6xl">
            Turn conversations into <span className="text-brand-600">promises kept.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-zinc-600">
            PromiseGraph finds every “I’ll do it by Friday” buried in your chats, meetings and emails — and makes sure it actually happens.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/app/capture" className="inline-flex h-11 items-center gap-2 rounded-lg bg-brand-600 px-5 text-sm font-medium text-white shadow-sm shadow-brand-600/25 hover:bg-brand-700">
              Analyze a conversation <ArrowRight className="size-4" />
            </Link>
            <Link to="/app" className="inline-flex h-11 items-center rounded-lg border border-zinc-200 bg-white px-5 text-sm font-medium text-zinc-800 hover:bg-zinc-50">
              Go to dashboard
            </Link>
          </div>
        </div>
        <HeroVisual />
      </section>

      <section className="border-y border-zinc-100 bg-zinc-50 px-5 py-20">
        <div className="mx-auto grid max-w-5xl items-center gap-12 md:grid-cols-2">
          <div>
            <p className="text-sm font-semibold text-brand-600">The problem</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-950">Promises are made in conversations. Task lists never hear about them.</h2>
            <p className="mt-4 leading-relaxed text-zinc-600">
              A teammate commits in Slack. A client deadline is agreed on a call. You offer to review something in a meeting. Nobody types those into a task manager — so they quietly slip.
            </p>
          </div>
          <figure className="rounded-2xl border border-zinc-200 bg-white p-7 shadow-card">
            <Quote className="size-6 text-brand-300" />
            <blockquote className="mt-3 text-xl font-medium leading-snug tracking-tight text-zinc-900">
              People don’t forget because they don’t care. They forget because their commitments are scattered across conversations.
            </blockquote>
            <figcaption className="mt-4 text-sm text-zinc-500">PromiseGraph turns those conversations into actionable responsibilities.</figcaption>
          </figure>
        </div>
      </section>

      <section id="how" className="px-5 py-20">
        <div className="mx-auto max-w-5xl">
          <p className="text-center text-sm font-semibold text-brand-600">How it works</p>
          <h2 className="mt-2 text-center text-3xl font-semibold tracking-tight">From chat log to accountability in seconds</h2>
          <ol className="mt-12 grid gap-6 md:grid-cols-4">
            {[
              ['Capture', 'Paste a chat or meeting notes, or upload a transcript.'],
              ['Understand', 'Bedrock extracts who promised what, to whom, by when.'],
              ['Confirm', 'Review, correct and save — nothing is stored unseen.'],
              ['Follow through', 'Track deadlines, explore the graph, ask questions.'],
            ].map(([t, d], i) => (
              <li key={t} className="rounded-xl border border-zinc-200 p-5">
                <span className="font-mono text-xs text-zinc-400">0{i + 1}</span>
                <p className="mt-2 font-semibold text-zinc-900">{t}</p>
                <p className="mt-1 text-sm leading-relaxed text-zinc-600">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="features" className="border-t border-zinc-100 bg-zinc-50 px-5 py-20">
        <div className="mx-auto max-w-5xl">
          <h2 className="text-center text-3xl font-semibold tracking-tight">Built for people who keep their word</h2>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <div key={title} className="rounded-xl border border-zinc-200 bg-white p-6 shadow-card">
                <span className="flex size-9 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                  <Icon className="size-[18px]" />
                </span>
                <p className="mt-4 font-semibold text-zinc-900">{title}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="px-5 py-16">
        <div className="mx-auto max-w-5xl text-center">
          <p className="text-sm font-semibold text-zinc-500">Serverless on AWS</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {AWS.map((s) => (
              <span key={s} className="rounded-full border border-zinc-200 px-3 py-1 text-xs font-medium text-zinc-600">
                {s}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="px-5 pb-20">
        <div className="mx-auto flex max-w-5xl flex-col items-center gap-5 rounded-2xl bg-zinc-950 px-8 py-14 text-center">
          <h2 className="max-w-xl text-3xl font-semibold tracking-tight text-white">Stop losing promises in the scroll.</h2>
          <Link to="/app/capture" className="inline-flex h-11 items-center gap-2 rounded-lg bg-white px-5 text-sm font-medium text-zinc-900 hover:bg-zinc-100">
            Analyze your first conversation <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>

      <footer className="border-t border-zinc-100 px-5 py-8 text-center text-xs text-zinc-400">PromiseGraph · Built on AWS Servers</footer>
    </div>
  );
}

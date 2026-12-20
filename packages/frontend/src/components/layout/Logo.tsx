import { Link } from 'react-router-dom';

export function LogoMark({ className = 'size-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="#4F46E5" />
      <path d="M10 11 16 22 22 11" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" opacity=".9" />
      <circle cx="10" cy="11" r="3.2" fill="#fff" />
      <circle cx="22" cy="11" r="3.2" fill="#fff" opacity=".75" />
      <circle cx="16" cy="22" r="3.2" fill="#fff" />
    </svg>
  );
}

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2">
      <LogoMark />
      {!compact && <span className="text-[15px] font-semibold tracking-tight text-zinc-900">PromiseGraph</span>}
    </Link>
  );
}

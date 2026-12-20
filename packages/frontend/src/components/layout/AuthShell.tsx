import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { cognitoEnabled } from '../../lib/auth';
import { Logo } from './Logo';

export function AuthShell({
  title,
  subtitle,
  maxWidth = 'max-w-md',
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 py-10">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,var(--color-brand-50),transparent_70%)]" />
      <div className={`relative w-full ${maxWidth}`}>
        <div className="mb-6 flex flex-col items-center text-center">
          <Link to="/" className="inline-flex">
            <Logo />
          </Link>
          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-zinc-950">{title}</h1>
          {subtitle && <p className="mt-1.5 text-sm text-zinc-500">{subtitle}</p>}
          {!cognitoEnabled && (
            <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-800">
              <ShieldCheck className="size-3" /> Local dev auth mode (Cognito disabled)
            </span>
          )}
        </div>
        {children}
        {footer && <div className="mt-5 text-center text-xs text-zinc-500">{footer}</div>}
      </div>
    </div>
  );
}

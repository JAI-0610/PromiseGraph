import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { auth, getAuthAccountHint } from '../lib/auth';
import { qk } from '../lib/hooks';
import { AuthShell } from '../components/layout/AuthShell';
import { Button, Card, Input, Label } from '../components/ui';

/** Dedicated Sign In page (supports Amazon Cognito and local development mode). */
export function SignIn() {
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const from = (location.state as { from?: string } | null)?.from ?? '/app';
  const hint = getAuthAccountHint();

  const [email, setEmail] = useState(hint.email ?? '');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const finishSignIn = async () => {
    qc.invalidateQueries({ queryKey: qk.me });
    try {
      const me = await api.me();
      qc.setQueryData(qk.me, me);
      if (!me.settings.profileCompleted && !me.settings.displayName) {
        navigate('/profile/create', { replace: true });
        return;
      }
    } catch {
      /* proceed to target route if profile fetch fails */
    }
    navigate(from, { replace: true });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (needsConfirm) {
      run(async () => {
        await auth.confirm(email, code);
        const step = await auth.signIn(email, password);
        if (step === 'DONE') await finishSignIn();
        else setError(`Additional sign-in step required: ${step}`);
      });
      return;
    }

    run(async () => {
      const step = await auth.signIn(email, password);
      if (step === 'DONE') {
        await finishSignIn();
      } else if (step === 'CONFIRM_SIGN_UP') {
        setInfo(`Please enter the verification code sent to ${email}.`);
        setNeedsConfirm(true);
      } else {
        setError(`Additional sign-in step required: ${step}`);
      }
    });
  };

  return (
    <AuthShell
      title={needsConfirm ? 'Verify your email' : 'Welcome back'}
      subtitle={needsConfirm ? 'Confirm your email address to finish signing in.' : 'Sign in to track your promises and deadlines.'}
      footer={
        <div className="space-y-1.5">
          <p>
            New to PromiseGraph?{' '}
            <Link to="/signup" className="font-medium text-brand-600 hover:text-brand-700">
              Create an account
            </Link>
          </p>
          <p>
            <Link to="/" className="text-zinc-400 hover:text-zinc-600">
              ← Back to home
            </Link>
          </p>
        </div>
      }
    >
      <Card className="p-6">
        <form onSubmit={submit} className="space-y-4">
          {!needsConfirm ? (
            <>
              <div>
                <Label htmlFor="si-email">Email address</Label>
                <Input
                  id="si-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  required
                  autoFocus
                  autoComplete="email"
                />
              </div>
              <div>
                <Label htmlFor="si-pass">Password</Label>
                <div className="relative">
                  <Input
                    id="si-pass"
                    type={showPass ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    required
                    minLength={8}
                    autoComplete="current-password"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
                  >
                    {showPass ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div>
              <Label htmlFor="si-code">Verification code</Label>
              <Input
                id="si-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="6-digit code"
                required
                inputMode="numeric"
                autoComplete="one-time-code"
              />
              <button
                type="button"
                className="mt-1.5 text-xs font-medium text-brand-600 hover:text-brand-700"
                onClick={() => run(() => auth.resend(email).then(() => setInfo('Verification code re-sent.')))}
              >
                Resend code
              </button>
            </div>
          )}

          {info && <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">{info}</p>}
          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}

          <Button type="submit" variant="primary" size="lg" className="w-full" icon={<LogIn className="size-4" />} loading={busy}>
            {needsConfirm ? 'Verify & sign in' : 'Sign in'}
          </Button>
        </form>
      </Card>
    </AuthShell>
  );
}

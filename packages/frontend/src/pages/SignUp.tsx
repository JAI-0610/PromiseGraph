import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, Eye, EyeOff, UserPlus } from 'lucide-react';
import { auth } from '../lib/auth';
import { AuthShell } from '../components/layout/AuthShell';
import { Button, Card, Input, Label, cx } from '../components/ui';

/** Dedicated Sign Up page: creates the account, verifies email (Cognito), then launches Profile Creation. */
export function SignUp() {
  const navigate = useNavigate();
  const [step, setStep] = useState<'register' | 'confirm'>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const checks = [
    { label: 'At least 8 characters', ok: password.length >= 8 },
    { label: 'Uppercase & lowercase letter', ok: /[A-Z]/.test(password) && /[a-z]/.test(password) },
    { label: 'Contains a number', ok: /\d/.test(password) },
  ];
  const passwordValid = checks.every((c) => c.ok);
  const passwordsMatch = password.length > 0 && password === confirmPassword;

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

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 'register') {
      if (!passwordValid) return setError('Please meet all password requirements.');
      if (!passwordsMatch) return setError('Passwords do not match.');
      run(async () => {
        const nextStep = await auth.signUp(email, password, name);
        if (nextStep === 'CONFIRM_SIGN_UP') {
          setInfo(`We sent a 6-digit verification code to ${email.trim()}.`);
          setStep('confirm');
          return;
        }
        navigate('/profile/create', { replace: true, state: { name: name.trim(), email: email.trim() } });
      });
      return;
    }

    run(async () => {
      await auth.confirm(email, code);
      const signInStep = await auth.signIn(email, password);
      if (signInStep === 'DONE') {
        navigate('/profile/create', { replace: true, state: { name: name.trim(), email: email.trim() } });
      } else {
        navigate('/signin', { replace: true });
      }
    });
  };

  return (
    <AuthShell
      title={step === 'register' ? 'Create your account' : 'Verify your email'}
      subtitle={step === 'register' ? 'Step 1 of 2 — Account credentials' : 'Enter the verification code sent to your inbox.'}
      footer={
        <div className="space-y-1.5">
          <p>
            Already have an account?{' '}
            <Link to="/signin" className="font-medium text-brand-600 hover:text-brand-700">
              Sign in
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
          {step === 'register' ? (
            <>
              <div>
                <Label htmlFor="su-name">Full name *</Label>
                <Input
                  id="su-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  required
                  autoFocus
                  autoComplete="name"
                />
              </div>
              <div>
                <Label htmlFor="su-email">Email address *</Label>
                <Input
                  id="su-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="alex@company.com"
                  required
                  autoComplete="email"
                />
              </div>
              <div>
                <Label htmlFor="su-pass">Password *</Label>
                <div className="relative">
                  <Input
                    id="su-pass"
                    type={showPass ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a strong password"
                    required
                    minLength={8}
                    autoComplete="new-password"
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
                <ul className="mt-2 space-y-1">
                  {checks.map((c) => (
                    <li key={c.label} className={cx('flex items-center gap-1.5 text-[11px]', c.ok ? 'text-emerald-700' : 'text-zinc-400')}>
                      <Check className={cx('size-3', c.ok ? 'text-emerald-600' : 'text-zinc-300')} />
                      {c.label}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <Label htmlFor="su-confirm">Confirm password *</Label>
                <Input
                  id="su-confirm"
                  type={showPass ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  required
                  autoComplete="new-password"
                />
                {confirmPassword && !passwordsMatch && <p className="mt-1 text-[11px] text-rose-600">Passwords do not match.</p>}
              </div>
            </>
          ) : (
            <div>
              <Label htmlFor="su-code">Verification code *</Label>
              <Input
                id="su-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="6-digit code"
                required
                autoFocus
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

          <Button type="submit" variant="primary" size="lg" className="w-full" icon={<UserPlus className="size-4" />} loading={busy}>
            {step === 'register' ? 'Continue to profile setup' : 'Verify & continue to profile'}
          </Button>
        </form>
      </Card>
    </AuthShell>
  );
}

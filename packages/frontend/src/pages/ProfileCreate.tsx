import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, BellRing, Briefcase, CheckCircle2, Globe, Sparkles, UserCheck } from 'lucide-react';
import { api, browserTimezone } from '../lib/api';
import { cognitoEnabled, getAuthAccountHint } from '../lib/auth';
import { qk, useInvalidateAll, useMe } from '../lib/hooks';
import { toast } from '../lib/toast';
import { AuthShell } from '../components/layout/AuthShell';
import { Avatar, Button, Card, Input, Label, Select, Skeleton, Textarea, cx } from '../components/ui';

const ROLE_PRESETS = ['Software Engineer', 'Product Manager', 'Engineering Manager', 'Founder', 'Student', 'Designer'];

const ZONES: string[] = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    return [];
  }
})();

/** Separate Profile Creation / Onboarding page collecting required user details. */
export function ProfileCreate() {
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const invalidate = useInvalidateAll();
  const { data: me, isLoading } = useMe();
  const navState = (location.state as { name?: string; email?: string } | null) ?? {};
  const hint = getAuthAccountHint();

  const [form, setForm] = useState({
    name: '',
    displayName: '',
    email: '',
    role: '',
    organization: '',
    bio: '',
    timezone: browserTimezone,
    dueSoonDays: 3,
    emailReminders: false,
    seedDemo: false,
  });
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    if (!me || initialized) return;
    const initialName = me.name ?? navState.name ?? hint.name ?? '';
    const firstWord = initialName.trim().split(/\s+/)[0] ?? '';
    setForm({
      name: initialName,
      displayName: me.settings.displayName ?? firstWord,
      email: me.email && me.email !== 'you@localhost' ? me.email : navState.email ?? hint.email ?? me.email ?? '',
      role: me.settings.role ?? '',
      organization: me.settings.organization ?? '',
      bio: me.settings.bio ?? '',
      timezone: me.settings.timezone || browserTimezone,
      dueSoonDays: me.settings.dueSoonDays ?? 3,
      emailReminders: Boolean(me.settings.emailReminders),
      seedDemo: false,
    });
    setInitialized(true);
  }, [me, initialized, navState.name, navState.email, hint.name, hint.email]);

  const save = useMutation({
    mutationFn: async () => {
      const updated = await api.updateSettings({
        name: form.name.trim(),
        email: !cognitoEnabled || !me?.email ? form.email.trim() : undefined,
        displayName: form.displayName.trim(),
        role: form.role.trim(),
        organization: form.organization.trim() || null,
        bio: form.bio.trim() || null,
        timezone: form.timezone,
        dueSoonDays: form.dueSoonDays,
        emailReminders: form.emailReminders,
        profileCompleted: true,
      });
      if (form.seedDemo) await api.seedDemo();
      return updated;
    },
    onSuccess: (updated) => {
      qc.setQueryData(qk.me, updated);
      invalidate();
      toast.success('Profile created');
      navigate('/app', { replace: true });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const emailLocked = Boolean(cognitoEnabled && me?.email);
  const canSubmit =
    form.name.trim().length > 0 &&
    form.displayName.trim().length > 0 &&
    form.email.trim().includes('@') &&
    form.role.trim().length > 0 &&
    form.timezone.trim().length > 0;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) {
      toast.error('Please fill in all required fields marked with *');
      return;
    }
    save.mutate();
  };

  return (
    <AuthShell
      title="Create your profile"
      subtitle="Step 2 of 2 — Tell PromiseGraph who you are in conversations and how to track your deadlines."
      maxWidth="max-w-2xl"
      footer={
        <div className="flex flex-wrap items-center justify-center gap-4">
          <Link to="/app" className="text-zinc-500 hover:text-zinc-800">
            Skip to dashboard →
          </Link>
          <Link to="/signin" className="text-zinc-400 hover:text-zinc-600">
            Switch account
          </Link>
        </div>
      }
    >
      {isLoading ? (
        <Skeleton className="h-[520px] rounded-xl" />
      ) : (
        <Card className="overflow-hidden">
          <div className="flex items-center gap-4 border-b border-zinc-100 bg-zinc-50/70 px-6 py-4">
            <Avatar name={form.name || form.displayName || 'You'} size="md" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-zinc-900">{form.name.trim() || 'Your full name'}</p>
              <p className="truncate text-xs text-zinc-500">
                {form.role.trim() || 'Role'}
                {form.organization.trim() ? ` · ${form.organization.trim()}` : ''}
                {form.displayName.trim() ? ` · Matched as “${form.displayName.trim()}”` : ''}
              </p>
            </div>
            {me?.settings.profileCompleted && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                <CheckCircle2 className="size-3" /> Completed
              </span>
            )}
          </div>

          <form onSubmit={submit} className="space-y-6 p-6">
            <section className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
                <UserCheck className="size-3.5" /> Identity & Conversation Matching
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="pc-name">Full name *</Label>
                  <Input
                    id="pc-name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Alex Rivera"
                    required
                    autoFocus
                  />
                </div>
                <div>
                  <Label htmlFor="pc-display" hint="speaker label in chats">
                    Name in conversations *
                  </Label>
                  <Input
                    id="pc-display"
                    value={form.displayName}
                    onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                    placeholder="Alex"
                    required
                  />
                  <p className="mt-1 text-[11px] text-zinc-400">
                    Used to map “I / me” and answer “What did I promise?”.
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="pc-email" hint={emailLocked ? 'verified by Cognito' : undefined}>
                    Email address *
                  </Label>
                  <Input
                    id="pc-email"
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="alex@company.com"
                    required
                    disabled={emailLocked}
                  />
                </div>
              </div>
            </section>

            <section className="space-y-3 border-t border-zinc-100 pt-5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
                <Briefcase className="size-3.5" /> Work & Context
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="pc-role">Role / Title *</Label>
                  <Input
                    id="pc-role"
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value })}
                    placeholder="e.g. Software Engineer"
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="pc-org" hint="optional">
                    Team / Organization
                  </Label>
                  <Input
                    id="pc-org"
                    value={form.organization}
                    onChange={(e) => setForm({ ...form, organization: e.target.value })}
                    placeholder="e.g. Payments Team"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ROLE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setForm({ ...form, role: preset })}
                    className={cx(
                      'rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors',
                      form.role === preset
                        ? 'border-brand-300 bg-brand-50 text-brand-700'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50',
                    )}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <div>
                <Label htmlFor="pc-bio" hint="optional">
                  Focus / Responsibilities
                </Label>
                <Textarea
                  id="pc-bio"
                  rows={2}
                  maxLength={300}
                  value={form.bio}
                  onChange={(e) => setForm({ ...form, bio: e.target.value })}
                  placeholder="Projects or deliverables you want to stay on top of..."
                />
              </div>
            </section>

            <section className="space-y-4 border-t border-zinc-100 pt-5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
                <Globe className="size-3.5" /> Deadlines & Alerts
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="pc-tz">Timezone *</Label>
                  {ZONES.length ? (
                    <Select id="pc-tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
                      {!ZONES.includes(form.timezone) && <option value={form.timezone}>{form.timezone}</option>}
                      {ZONES.map((z) => (
                        <option key={z}>{z}</option>
                      ))}
                    </Select>
                  ) : (
                    <Input id="pc-tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} required />
                  )}
                  {form.timezone !== browserTimezone && (
                    <button
                      type="button"
                      className="mt-1 text-[11px] font-medium text-brand-600"
                      onClick={() => setForm({ ...form, timezone: browserTimezone })}
                    >
                      Use browser timezone ({browserTimezone})
                    </button>
                  )}
                </div>
                <div>
                  <Label htmlFor="pc-soon">“Due soon” alert window *</Label>
                  <Select
                    id="pc-soon"
                    value={form.dueSoonDays}
                    onChange={(e) => setForm({ ...form, dueSoonDays: Number(e.target.value) })}
                  >
                    {[1, 2, 3, 5, 7, 14].map((d) => (
                      <option key={d} value={d}>
                        {d} day{d === 1 ? '' : 's'} before deadline
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="space-y-2.5">
                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-zinc-200 px-3.5 py-3 text-sm hover:bg-zinc-50">
                  <input
                    type="checkbox"
                    checked={form.emailReminders}
                    onChange={(e) => setForm({ ...form, emailReminders: e.target.checked })}
                    className="mt-0.5 size-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span className="flex-1">
                    <span className="flex items-center gap-1.5 font-medium text-zinc-800">
                      <BellRing className="size-3.5 text-zinc-400" /> Email deadline reminders
                    </span>
                    <span className="block text-xs text-zinc-500">
                      Receive an Amazon SES digest when promises become due soon, due today, or overdue.
                    </span>
                  </span>
                </label>

                {!me?.settings.profileCompleted && (
                  <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-zinc-200 bg-zinc-50/60 px-3.5 py-3 text-sm hover:bg-zinc-50">
                    <input
                      type="checkbox"
                      checked={form.seedDemo}
                      onChange={(e) => setForm({ ...form, seedDemo: e.target.checked })}
                      className="mt-0.5 size-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                    />
                    <span className="flex-1">
                      <span className="flex items-center gap-1.5 font-medium text-zinc-800">
                        <Sparkles className="size-3.5 text-brand-500" /> Load sample workspace
                      </span>
                      <span className="block text-xs text-zinc-500">
                        Populate 3 sample conversations and 12 commitments so you can explore the dashboard and graph immediately.
                      </span>
                    </span>
                  </label>
                )}
              </div>
            </section>

            <div className="flex items-center justify-end gap-3 border-t border-zinc-100 pt-4">
              <Button type="button" onClick={() => navigate('/app')}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={!canSubmit}
                loading={save.isPending}
                icon={<ArrowRight className="size-4" />}
              >
                Save profile & open workspace
              </Button>
            </div>
          </form>
        </Card>
      )}
    </AuthShell>
  );
}

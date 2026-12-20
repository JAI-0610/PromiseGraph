import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Cloud, Database, Sparkles, Trash2, User } from 'lucide-react';
import { api, browserTimezone } from '../lib/api';
import { qk, useInvalidateAll, useMe, useSystem } from '../lib/hooks';
import { toast } from '../lib/toast';
import { Button, Card, CardHeader, Input, Label, Modal, ProviderBadge, Select, Skeleton } from '../components/ui';

const ZONES: string[] = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    return [];
  }
})();

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 text-sm">
      <span className="text-zinc-500">{label}</span>
      <span className="text-right font-medium text-zinc-800">{value}</span>
    </div>
  );
}

export function Settings() {
  const qc = useQueryClient();
  const invalidate = useInvalidateAll();
  const { data: me, isLoading } = useMe();
  const { data: system } = useSystem();
  const [form, setForm] = useState({ name: '', displayName: '', role: '', organization: '', timezone: browserTimezone, dueSoonDays: 3, emailReminders: false });
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (me)
      setForm({
        name: me.name ?? '',
        displayName: me.settings.displayName ?? '',
        role: me.settings.role ?? '',
        organization: me.settings.organization ?? '',
        timezone: me.settings.timezone,
        dueSoonDays: me.settings.dueSoonDays,
        emailReminders: Boolean(me.settings.emailReminders),
      });
  }, [me]);

  const save = useMutation({
    mutationFn: () =>
      api.updateSettings({
        name: form.name.trim() || null,
        displayName: form.displayName.trim() || null,
        role: form.role.trim() || null,
        organization: form.organization.trim() || null,
        timezone: form.timezone,
        dueSoonDays: form.dueSoonDays,
        emailReminders: form.emailReminders,
      }),
    onSuccess: (p) => {
      qc.setQueryData(qk.me, p);
      invalidate();
      toast.success('Settings saved');
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const seed = useMutation({
    mutationFn: api.seedDemo,
    onSuccess: (r) => {
      invalidate();
      toast.success(`Demo data loaded: ${r.commitments} commitments, ${r.notifications} reminders`);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const scan = useMutation({
    mutationFn: api.scanDeadlines,
    onSuccess: (r) => {
      invalidate();
      toast.info(`Checked ${r.scanned} deadline${r.scanned === 1 ? '' : 's'} — ${r.notifications} new reminder${r.notifications === 1 ? '' : 's'}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const reset = useMutation({
    mutationFn: api.deleteMyData,
    onSuccess: (r) => {
      invalidate();
      setConfirmReset(false);
      toast.success(`Deleted ${r.deleted} records`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading) return <Skeleton className="mx-auto h-96 max-w-3xl rounded-xl" />;
  const dirty =
    me &&
    (form.name !== (me.name ?? '') ||
      form.displayName !== (me.settings.displayName ?? '') ||
      form.role !== (me.settings.role ?? '') ||
      form.organization !== (me.settings.organization ?? '') ||
      form.timezone !== me.settings.timezone ||
      form.dueSoonDays !== me.settings.dueSoonDays ||
      form.emailReminders !== Boolean(me.settings.emailReminders));

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Settings</h2>
        <p className="mt-1 text-sm text-zinc-500">{me?.email ?? 'Local development user'}</p>
      </div>

      <Card>
        <CardHeader
          title="Profile & deadlines"
          icon={<User className="size-4" />}
          action={
            <Link to="/profile/create" className="text-xs font-medium text-brand-600 hover:text-brand-700">
              Profile setup →
            </Link>
          }
        />
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <div>
            <Label htmlFor="s-fullname">Full name</Label>
            <Input id="s-fullname" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Alex Rivera" />
          </div>
          <div>
            <Label htmlFor="s-name" hint="used for “what did I promise…”">Your name in conversations</Label>
            <Input id="s-name" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} placeholder="e.g. Alex" />
          </div>
          <div>
            <Label htmlFor="s-role" hint="optional">Role / Title</Label>
            <Input id="s-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} placeholder="e.g. Software Engineer" />
          </div>
          <div>
            <Label htmlFor="s-org" hint="optional">Team / Organization</Label>
            <Input id="s-org" value={form.organization} onChange={(e) => setForm({ ...form, organization: e.target.value })} placeholder="e.g. Payments Team" />
          </div>
          <div>
            <Label htmlFor="s-tz">Timezone</Label>
            {ZONES.length ? (
              <Select id="s-tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
                {!ZONES.includes(form.timezone) && <option value={form.timezone}>{form.timezone}</option>}
                {ZONES.map((z) => (
                  <option key={z}>{z}</option>
                ))}
              </Select>
            ) : (
              <Input id="s-tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
            )}
            {form.timezone !== browserTimezone && (
              <button className="mt-1 text-[11px] text-brand-600" onClick={() => setForm({ ...form, timezone: browserTimezone })}>
                Use browser timezone ({browserTimezone})
              </button>
            )}
          </div>
          <div>
            <Label htmlFor="s-soon">“Due soon” window</Label>
            <Select id="s-soon" value={form.dueSoonDays} onChange={(e) => setForm({ ...form, dueSoonDays: Number(e.target.value) })}>
              {[1, 2, 3, 5, 7, 14].map((d) => (
                <option key={d} value={d}>
                  {d} day{d === 1 ? '' : 's'}
                </option>
              ))}
            </Select>
          </div>
          <div className="sm:col-span-2">
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-zinc-200 px-3.5 py-3 text-sm hover:bg-zinc-50">
              <input
                type="checkbox"
                checked={form.emailReminders}
                onChange={(e) => setForm({ ...form, emailReminders: e.target.checked })}
                className="mt-0.5 size-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
              />
              <span>
                <span className="block font-medium text-zinc-800">Email deadline reminders</span>
                <span className="block text-xs text-zinc-500">
                  Send a digest via Amazon SES when commitments become due soon, due today, or overdue (requires a verified sender in AWS).
                </span>
              </span>
            </label>
          </div>
        </div>
        <div className="flex justify-end border-t border-zinc-100 px-5 py-3">
          <Button variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
            Save changes
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader title="Deadline monitoring" icon={<CalendarClock className="size-4" />} subtitle="Forgotten-promise detection" />
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <p className="max-w-md text-sm text-zinc-600">
            The deadline monitor runs on a schedule ({system?.storage === 'dynamodb' ? 'Amazon EventBridge, hourly' : 'every 10 minutes in local dev'}) and creates one reminder when a promise becomes due soon, due today, or overdue. It never marks anything as completed.
          </p>
          <Button loading={scan.isPending} onClick={() => scan.mutate()}>
            Check deadlines now
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader title="System" icon={<Cloud className="size-4" />} subtitle="Where your data is processed and stored" />
        <div className="divide-y divide-zinc-100 px-5">
          <Row label="AI provider" value={system ? <ProviderBadge provider={system.aiProvider} modelId={system.modelId} /> : '…'} />
          <Row label="Database" value={system?.storage === 'dynamodb' ? 'Amazon DynamoDB' : 'Local JSON file (development)'} />
          <Row label="Document storage" value={system?.fileStorage === 's3' ? 'Amazon S3' : 'Local disk (development)'} />
          <Row label="Authentication" value={system?.auth === 'cognito' ? 'Amazon Cognito' : 'Local dev user (no sign-in)'} />
          {system?.region && <Row label="AWS region" value={<span className="font-mono text-xs">{system.region}</span>} />}
        </div>
        {system?.aiProvider === 'local-rules' && (
          <p className="mx-5 mb-5 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">
            Extraction is running on the local rule-based extractor, not Amazon Bedrock. Set <code className="font-mono">AI_PROVIDER=bedrock</code> on the backend to use Bedrock.
          </p>
        )}
      </Card>

      <Card>
        <CardHeader title="Data" icon={<Database className="size-4" />} />
        <div className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Demo workspace</p>
              <p className="text-sm text-zinc-500">Loads three realistic past conversations with overdue, due-soon and completed promises. Replaces previous demo data only.</p>
            </div>
            <Button icon={<Sparkles className="size-4" />} loading={seed.isPending} onClick={() => seed.mutate()}>
              Load demo data
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-4">
            <div>
              <p className="text-sm font-medium text-rose-700">Delete all my data</p>
              <p className="text-sm text-zinc-500">Permanently deletes your conversations, commitments, projects, activity and reminders.</p>
            </div>
            <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => setConfirmReset(true)}>
              Delete data
            </Button>
          </div>
        </div>
      </Card>

      <Modal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Delete all your data?"
        footer={
          <>
            <Button onClick={() => setConfirmReset(false)}>Cancel</Button>
            <Button variant="danger" loading={reset.isPending} onClick={() => reset.mutate()}>
              Delete everything
            </Button>
          </>
        }
      >
        This permanently deletes every conversation, commitment, project, activity entry and reminder in your account. It cannot be undone. Your settings are kept.
      </Modal>
    </div>
  );
}

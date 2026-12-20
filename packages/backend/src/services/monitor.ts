import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import {
  addDays,
  daysBetween,
  effectiveStatus,
  todayInTimezone,
  type AppNotification,
  type Commitment,
  type NotificationKind,
  type UserProfile,
} from '@promisegraph/shared';
import { config } from '../config';
import { newId, nowIso } from '../lib/ids';
import { errorFields, log } from '../lib/logger';
import { getRepository } from '../repo';
import { makeActivity } from './core';

export interface MonitorResult {
  scanned: number;
  notifications: number;
  overdueDetected: number;
  dueSoon: number;
  dueToday: number;
  emailsSent: number;
}

let sesClient: SESClient | null = null;

async function sendReminderDigest(profile: UserProfile, items: AppNotification[]): Promise<boolean> {
  if (!profile.settings.emailReminders || !profile.email || items.length === 0) return false;
  if (!config.sesFromEmail) {
    log.info('monitor.email_skipped', { userId: profile.userId, reason: 'SES_FROM_EMAIL not configured', count: items.length });
    return false;
  }
  sesClient ??= new SESClient({ region: config.region });
  const subject = `PromiseGraph: ${items.length} commitment reminder${items.length === 1 ? '' : 's'}`;
  const textBody = [
    `Hi${profile.settings.displayName ? ` ${profile.settings.displayName}` : ''},`,
    '',
    'Here are your upcoming and overdue commitments:',
    '',
    ...items.map((n) => `• [${n.title}] ${n.body}`),
    '',
    '— PromiseGraph',
  ].join('\n');
  try {
    await sesClient.send(
      new SendEmailCommand({
        Source: config.sesFromEmail,
        Destination: { ToAddresses: [profile.email] },
        Message: {
          Subject: { Data: subject, Charset: 'UTF-8' },
          Body: { Text: { Data: textBody, Charset: 'UTF-8' } },
        },
      }),
    );
    log.info('monitor.email_sent', { userId: profile.userId, count: items.length });
    return true;
  } catch (err) {
    log.warn('monitor.email_failed', { userId: profile.userId, ...errorFields(err) });
    return false;
  }
}

function message(kind: NotificationKind, c: Commitment, days: number): { title: string; body: string } {
  const owner = c.recipient ? `${c.person} → ${c.recipient}` : c.person;
  switch (kind) {
    case 'overdue':
      return { title: 'Commitment overdue', body: `${owner}: "${c.description}" was due ${c.deadline} (${Math.abs(days)} day${days === -1 ? '' : 's'} ago).` };
    case 'due_today':
      return { title: 'Due today', body: `${owner}: "${c.description}" is due today.` };
    case 'due_soon':
      return { title: 'Due soon', body: `${owner}: "${c.description}" is due ${c.deadline} (in ${days} day${days === 1 ? '' : 's'}).` };
  }
}

/**
 * Forgotten-promise detection. Runs on an EventBridge schedule in AWS (all users) and on demand
 * per user. It never changes a commitment's status — it only records that a reminder was sent,
 * so each kind of reminder fires once per deadline.
 */
export async function runDeadlineMonitor(opts: { userId?: string; now?: Date } = {}): Promise<MonitorResult> {
  const repo = getRepository();
  const now = opts.now ?? new Date();
  const result: MonitorResult = { scanned: 0, notifications: 0, overdueDetected: 0, dueSoon: 0, dueToday: 0, emailsSent: 0 };

  // Max due-soon window is 30 days; +1 covers timezones ahead of UTC.
  const horizon = addDays(todayInTimezone('UTC', now), 31);
  const candidates = opts.userId
    ? (await repo.listCommitments(opts.userId)).filter((c) => c.status === 'pending' && c.deadline && c.deadline <= horizon)
    : await repo.listOpenCommitmentsDueBy(horizon);

  const profiles = new Map<string, UserProfile | null>();
  const userNotifications = new Map<string, AppNotification[]>();
  for (const c of candidates) {
    if (!profiles.has(c.userId)) profiles.set(c.userId, await repo.getProfile(c.userId));
    const profile = profiles.get(c.userId);
    const tz = profile?.settings.timezone ?? 'UTC';
    const dueSoonDays = profile?.settings.dueSoonDays ?? 3;
    const today = todayInTimezone(tz, now);
    result.scanned++;

    const status = effectiveStatus(c, today, dueSoonDays);
    const days = daysBetween(today, c.deadline!);
    let kind: NotificationKind | null = null;
    if (status === 'overdue') kind = 'overdue';
    else if (status === 'due_soon' && days === 0) kind = 'due_today';
    else if (status === 'due_soon') kind = 'due_soon';
    if (!kind || c.remindersSent?.[kind]) continue;

    const { title, body } = message(kind, c, days);
    const notification: AppNotification = {
      notificationId: newId('ntf_'),
      userId: c.userId,
      commitmentId: c.commitmentId,
      kind,
      title,
      body,
      read: false,
      createdAt: nowIso(),
    };
    await repo.putNotification(notification);
    await repo.putCommitment({ ...c, remindersSent: { ...(c.remindersSent ?? {}), [kind]: today } });
    await repo.putActivity(
      makeActivity(
        c.userId,
        kind === 'overdue' ? 'overdue_detected' : 'reminder_due_soon',
        kind === 'overdue' ? `Overdue: "${c.description}" (${c.person})` : `Reminder: "${c.description}" due ${kind === 'due_today' ? 'today' : c.deadline}`,
        { commitmentId: c.commitmentId, conversationId: c.conversationId },
        { kind },
      ),
    );
    userNotifications.set(c.userId, [...(userNotifications.get(c.userId) ?? []), notification]);
    result.notifications++;
    if (kind === 'overdue') result.overdueDetected++;
    else if (kind === 'due_today') result.dueToday++;
    else result.dueSoon++;
  }

  for (const [uid, items] of userNotifications) {
    const profile = profiles.get(uid);
    if (profile && (await sendReminderDigest(profile, items))) result.emailsSent++;
  }

  log.info('monitor.completed', { scope: opts.userId ? 'user' : 'all', ...result });
  return result;
}

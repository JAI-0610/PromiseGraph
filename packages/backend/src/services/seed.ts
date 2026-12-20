import { addDays, normalizeName, type Activity, type Commitment, type Conversation, type UserProfile } from '@promisegraph/shared';
import { newId } from '../lib/ids';
import { getRepository } from '../repo';
import { ensureProjects, makeActivity, todayFor } from './core';
import { runDeadlineMonitor } from './monitor';

/**
 * Realistic historical demo data, dated relative to "today" so overdue / due-soon states are
 * always meaningful. Records are marked provider "seed" and conversations isDemo=true — they
 * are never presented as AI output.
 */
interface SeedItem {
  person: string;
  recipient: string | null;
  description: string;
  sourceText: string;
  phrase: string | null;
  dueOffset: number | null; // days relative to the conversation date
  status: Commitment['status'];
}

interface SeedConversation {
  title: string;
  project: string;
  dayOffset: number; // relative to today
  lines: string[];
  items: SeedItem[];
}

const DATA: SeedConversation[] = [
  {
    title: 'Sprint 14 planning',
    project: 'Project Alpha',
    dayOffset: -18,
    lines: [
      'Alex: Morning all. Quick plan for sprint 14 on Project Alpha.',
      "Alex: John, I'll update the API documentation for the checkout service within ten days.",
      "John: I'll set up the staging database in two days.",
      "Sarah: I'll share the onboarding flow wireframes in four days.",
      "Priya: John, I'll write load tests for the payments endpoint in two weeks.",
      'John: Should we also look at the caching layer? Maybe later.',
    ],
    items: [
      { person: 'Alex', recipient: 'John', description: 'Update the API documentation for the checkout service', sourceText: "John, I'll update the API documentation for the checkout service within ten days.", phrase: 'within ten days', dueOffset: 10, status: 'pending' },
      { person: 'John', recipient: null, description: 'Set up the staging database', sourceText: "I'll set up the staging database in two days.", phrase: 'in two days', dueOffset: 2, status: 'completed' },
      { person: 'Sarah', recipient: null, description: 'Share the onboarding flow wireframes', sourceText: "I'll share the onboarding flow wireframes in four days.", phrase: 'in four days', dueOffset: 4, status: 'completed' },
      { person: 'Priya', recipient: 'John', description: 'Write load tests for the payments endpoint', sourceText: "John, I'll write load tests for the payments endpoint in two weeks.", phrase: 'in two weeks', dueOffset: 14, status: 'pending' },
    ],
  },
  {
    title: 'Client call — Northwind redesign',
    project: 'Northwind Redesign',
    dayOffset: -9,
    lines: [
      "Maria: Thanks for joining. We'd love to see the new homepage direction soon.",
      "Sarah: Maria, I'll send the revised homepage mockups within a week.",
      "Maria: Great. I'll provide the brand guidelines and logo files in four days.",
      "John: I'll send you the project estimate in ten days.",
      'Maria: If budget allows, we might add a blog section later.',
    ],
    items: [
      { person: 'Sarah', recipient: 'Maria', description: 'Send the revised homepage mockups', sourceText: "Maria, I'll send the revised homepage mockups within a week.", phrase: 'within a week', dueOffset: 7, status: 'pending' },
      { person: 'Maria', recipient: 'Sarah', description: 'Provide the brand guidelines and logo files', sourceText: "I'll provide the brand guidelines and logo files in four days.", phrase: 'in four days', dueOffset: 4, status: 'completed' },
      { person: 'John', recipient: 'Maria', description: 'Send the project estimate', sourceText: "I'll send you the project estimate in ten days.", phrase: 'in ten days', dueOffset: 10, status: 'pending' },
    ],
  },
  {
    title: 'Weekly sync — Mobile App v2',
    project: 'Mobile App v2',
    dayOffset: -4,
    lines: [
      'Priya: Alex, can you review my push notification PR?',
      "Alex: Sure. Priya, I'll review the push notification PR in six days.",
      "Priya: I'll fix the Android crash on login in ten days.",
      "John: I'll prepare the Q1 roadmap draft in two weeks.",
      "Sarah: I'll run the usability test with five users.",
      "Alex: I'll migrate the CI pipeline to the new runners in three weeks.",
    ],
    items: [
      { person: 'Alex', recipient: 'Priya', description: 'Review the push notification PR', sourceText: "Priya, I'll review the push notification PR in six days.", phrase: 'in six days', dueOffset: 6, status: 'pending' },
      { person: 'Priya', recipient: null, description: 'Fix the Android crash on login', sourceText: "I'll fix the Android crash on login in ten days.", phrase: 'in ten days', dueOffset: 10, status: 'pending' },
      { person: 'John', recipient: null, description: 'Prepare the Q1 roadmap draft', sourceText: "I'll prepare the Q1 roadmap draft in two weeks.", phrase: 'in two weeks', dueOffset: 14, status: 'pending' },
      { person: 'Sarah', recipient: null, description: 'Run the usability test with five users', sourceText: "I'll run the usability test with five users.", phrase: null, dueOffset: null, status: 'pending' },
      { person: 'Alex', recipient: null, description: 'Migrate the CI pipeline to the new runners', sourceText: "I'll migrate the CI pipeline to the new runners in three weeks.", phrase: 'in three weeks', dueOffset: 21, status: 'cancelled' },
    ],
  },
];

async function removeDemoData(userId: string) {
  const repo = getRepository();
  const demo = (await repo.listConversations(userId)).filter((c) => c.isDemo);
  for (const c of demo) {
    for (const cm of await repo.listCommitmentsByConversation(userId, c.conversationId)) await repo.deleteCommitment(userId, cm.commitmentId);
    await repo.deleteConversation(userId, c.conversationId);
  }
}

export async function seedDemoData(profile: UserProfile) {
  const repo = getRepository();
  const userId = profile.userId;
  await removeDemoData(userId);
  const today = todayFor(profile);
  const tz = profile.settings.timezone;
  const projects = await ensureProjects(userId, DATA.map((d) => d.project));

  let commitmentCount = 0;
  const activities: Activity[] = [];
  for (const conv of DATA) {
    const date = addDays(today, conv.dayOffset);
    const at = (iso: string, hour: number) => `${iso}T${String(hour).padStart(2, '0')}:00:00.000Z`;
    const project = projects.get(normalizeName(conv.project))!;
    const conversationId = newId('conv_');
    const commitments: Commitment[] = conv.items.map((it, i) => {
      const deadline = it.dueOffset === null ? null : addDays(date, it.dueOffset);
      const completedAt = it.status === 'completed' && deadline ? at(addDays(deadline, -1), 16) : null;
      return {
        commitmentId: newId('cmt_'),
        userId,
        conversationId,
        person: it.person,
        recipient: it.recipient,
        description: it.description,
        project: project.name,
        projectId: project.projectId,
        deadline,
        deadlinePhrase: it.phrase,
        deadlineSource: deadline ? 'rule' : 'none',
        status: it.status,
        confidence: 0.92 - i * 0.01,
        sourceText: it.sourceText,
        provider: 'seed',
        completedAt,
        remindersSent: {},
        createdAt: at(date, 10),
        updatedAt: completedAt ?? at(date, 10),
      };
    });
    const conversation: Conversation = {
      conversationId,
      userId,
      title: conv.title,
      sourceType: 'meeting-notes',
      originalText: conv.lines.join('\n'),
      conversationDate: date,
      timezone: tz,
      defaultProject: project.name,
      s3Key: null,
      status: 'saved',
      extraction: null,
      error: null,
      savedCommitmentIds: commitments.map((c) => c.commitmentId),
      isDemo: true,
      createdAt: at(date, 10),
      updatedAt: at(date, 10),
    };
    await repo.putConversation(conversation);
    await repo.putCommitments(commitments);
    commitmentCount += commitments.length;
    for (const c of commitments) {
      activities.push(makeActivity(userId, 'commitment_created', `${c.person} committed to "${c.description}"`, { commitmentId: c.commitmentId, conversationId }, { demo: true }, c.createdAt));
      if (c.status === 'completed') activities.push(makeActivity(userId, 'status_changed', `"${c.description}" marked completed`, { commitmentId: c.commitmentId, conversationId }, { from: 'pending', to: 'completed', demo: true }, c.completedAt!));
      if (c.status === 'cancelled') activities.push(makeActivity(userId, 'status_changed', `"${c.description}" cancelled`, { commitmentId: c.commitmentId, conversationId }, { from: 'pending', to: 'cancelled', demo: true }, at(addDays(today, -1), 11)));
    }
  }
  activities.push(makeActivity(userId, 'demo_seeded', `Demo data loaded (${DATA.length} conversations, ${commitmentCount} commitments)`, {}, { demo: true }));
  await repo.putActivities(activities);
  const monitor = await runDeadlineMonitor({ userId });
  return { conversations: DATA.length, commitments: commitmentCount, notifications: monitor.notifications };
}

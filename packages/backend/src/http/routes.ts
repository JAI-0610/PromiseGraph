import {
  analyzeRequestSchema,
  assistantQuerySchema,
  commitmentQuerySchema,
  createCommitmentSchema,
  createProjectSchema,
  followUpRequestSchema,
  presignRequestSchema,
  saveCandidatesSchema,
  updateCommitmentSchema,
  updateProjectSchema,
  updateSettingsSchema,
  type SystemInfo,
} from '@promisegraph/shared';
import { z } from 'zod';
import { getAiProvider } from '../ai';
import { config } from '../config';
import { notFound } from '../lib/errors';
import { getRepository } from '../repo';
import { getStorage } from '../storage';
import { askAssistant } from '../services/assistant';
import { createCommitments, deleteCommitment, draftCommitmentFollowUp, listCommitmentViews, updateCommitment } from '../services/commitments';
import {
  analyzeConversation,
  deleteConversation,
  getConversation,
  listConversationSummaries,
  retryAnalysis,
  saveConversationCommitments,
} from '../services/conversations';
import { getOrCreateProfile, viewsFor } from '../services/core';
import { runDeadlineMonitor } from '../services/monitor';
import { createProject, deleteProject, listProjectSummaries, updateProject } from '../services/projects';
import { seedDemoData } from '../services/seed';
import { Router, parseBody } from './router';

export function buildRouter(): Router {
  const r = new Router();

  // ---- system
  r.get('/health', async () => ({ ok: true, service: 'promisegraph', version: config.version }), true);

  r.get('/system', async () => {
    const ai = getAiProvider();
    const info: SystemInfo = {
      aiProvider: ai.name,
      modelId: ai.modelId,
      storage: getRepository().kind,
      fileStorage: getStorage().kind,
      auth: config.authMode === 'cognito' ? 'cognito' : 'local-dev',
      region: config.aiProvider === 'bedrock' || config.storage === 'dynamodb' ? config.region : null,
      version: config.version,
    };
    return info;
  });

  // ---- profile & settings
  r.get('/me', async ({ user }) => getOrCreateProfile(user));

  r.put('/me/settings', async ({ user, req }) => {
    const patch = parseBody(updateSettingsSchema, req.body);
    const profile = await getOrCreateProfile(user);
    const { name, email, ...settings } = patch;
    const nextEmail =
      email !== undefined && (config.authMode === 'local' || profile.email === null) ? email : profile.email;
    const next = {
      ...profile,
      name: name !== undefined ? name : profile.name,
      email: nextEmail,
      settings: { ...profile.settings, ...Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== undefined)) },
    };
    await getRepository().putProfile(next);
    return next;
  });

  r.delete('/me/data', async ({ user }) => {
    const deleted = await getRepository().deleteAllUserData(user.userId);
    await getStorage().deleteUserUploads(user.userId);
    return { deleted };
  });

  r.post('/demo/seed', async ({ user }) => seedDemoData(await getOrCreateProfile(user)));

  // ---- conversations & extraction
  r.get('/conversations', async ({ user }) => listConversationSummaries(user.userId));

  r.post('/conversations/analyze', async ({ user, req }) => {
    const body = parseBody(analyzeRequestSchema, req.body);
    const conversation = await analyzeConversation(await getOrCreateProfile(user), body);
    return { status: 202, body: conversation };
  });

  r.get('/conversations/:id', async ({ user, params, tz }) => {
    const conversation = await getConversation(user.userId, params.id);
    const profile = await getOrCreateProfile(user);
    const commitments = await listCommitmentViews(profile, { conversationId: params.id }, tz);
    return { conversation, commitments };
  });

  r.post('/conversations/:id/retry', async ({ user, params }) => ({ status: 202, body: await retryAnalysis(user.userId, params.id) }));

  r.post('/conversations/:id/commitments', async ({ user, params, req, tz }) => {
    const body = parseBody(saveCandidatesSchema, req.body);
    const created = await saveConversationCommitments(user.userId, params.id, body.commitments);
    const profile = await getOrCreateProfile(user);
    return { status: 201, body: viewsFor(profile, created, tz) };
  });

  r.delete('/conversations/:id', async ({ user, params, req }) => {
    await deleteConversation(user.userId, params.id, req.query.withCommitments === 'true');
    return { status: 204 };
  });

  // ---- commitments
  r.get('/commitments', async ({ user, req, tz }) => {
    const q = commitmentQuerySchema.parse(req.query);
    return listCommitmentViews(await getOrCreateProfile(user), q, tz);
  });

  r.post('/commitments', async ({ user, req, tz }) => {
    const body = parseBody(createCommitmentSchema, req.body);
    const { conversationId, ...item } = body;
    if (conversationId && !(await getRepository().getConversation(user.userId, conversationId))) throw notFound('Conversation');
    const [created] = await createCommitments(user.userId, [{ ...item, deadlineSource: item.deadline ? 'user' : 'none' }], { conversationId, provider: 'manual' });
    return { status: 201, body: viewsFor(await getOrCreateProfile(user), [created], tz)[0] };
  });

  r.patch('/commitments/:id', async ({ user, params, req, tz }) => {
    const patch = parseBody(updateCommitmentSchema, req.body);
    return updateCommitment(await getOrCreateProfile(user), params.id, patch, tz);
  });

  r.post('/commitments/:id/follow-up', async ({ user, params, req, tz }) => {
    const body = parseBody(followUpRequestSchema, req.body ?? {});
    return draftCommitmentFollowUp(await getOrCreateProfile(user), params.id, body, tz);
  });

  r.delete('/commitments/:id', async ({ user, params }) => {
    await deleteCommitment(user.userId, params.id);
    return { status: 204 };
  });

  // ---- projects
  r.get('/projects', async ({ user, tz }) => listProjectSummaries(await getOrCreateProfile(user), tz));
  r.post('/projects', async ({ user, req }) => {
    const body = parseBody(createProjectSchema, req.body);
    return { status: 201, body: await createProject(user.userId, body.name, body.description) };
  });
  r.patch('/projects/:id', async ({ user, params, req }) => updateProject(user.userId, params.id, parseBody(updateProjectSchema, req.body)));
  r.delete('/projects/:id', async ({ user, params }) => {
    await deleteProject(user.userId, params.id);
    return { status: 204 };
  });

  // ---- activity & notifications
  r.get('/activity', async ({ user, req }) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    return getRepository().listActivity(user.userId, limit);
  });
  r.get('/notifications', async ({ user }) => getRepository().listNotifications(user.userId, 50));
  r.post('/notifications/read', async ({ user, req }) => {
    const body = z.object({ ids: z.array(z.string().max(64)).max(200).optional() }).parse(req.body ?? {});
    await getRepository().markNotificationsRead(user.userId, body.ids ?? 'all');
    return { ok: true };
  });
  r.post('/notifications/scan', async ({ user }) => {
    await getOrCreateProfile(user);
    return runDeadlineMonitor({ userId: user.userId });
  });

  // ---- assistant
  r.post('/assistant/query', async ({ user, req, tz }) => {
    const body = parseBody(assistantQuerySchema, req.body);
    return askAssistant(await getOrCreateProfile(user), body.question, body.timezone ?? tz);
  });

  // ---- uploads
  r.post('/uploads/presign', async ({ user, req }) => {
    const body = parseBody(presignRequestSchema, req.body);
    return getStorage().presignUpload(user.userId, body.fileName, body.contentType);
  });

  return r;
}

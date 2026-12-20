import type {
  Activity,
  AppNotification,
  AssistantAnswer,
  CommitmentView,
  ConfirmedCandidate,
  Conversation,
  ConversationSummary,
  FollowUpChannel,
  FollowUpDraft,
  FollowUpTone,
  Project,
  ProjectSummary,
  StoredStatus,
  SystemInfo,
  UserProfile,
  UserSettings,
} from '@promisegraph/shared';
import { getIdToken } from './auth';

const BASE = ((import.meta.env.VITE_API_URL as string | undefined) || '/api').replace(/\/$/, '');

export const browserTimezone = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
})();

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'x-timezone': browserTimezone };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const token = await getIdToken();
  if (token) headers.authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'network_error', 'Cannot reach the PromiseGraph API. Is the backend running?');
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    const err = data?.error ?? {};
    const detail = Array.isArray(err.details) ? ` — ${err.details.map((d: { path: string; message: string }) => `${d.path}: ${d.message}`).join('; ')}` : '';
    throw new ApiError(res.status, err.code ?? 'error', `${err.message ?? `Request failed (${res.status})`}${detail}`, err.details);
  }
  return data as T;
}

export interface CommitmentFilters {
  status?: string;
  person?: string;
  project?: string;
  conversationId?: string;
}

const qs = (params: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
  return s ? `?${s}` : '';
};

export const api = {
  system: () => request<SystemInfo>('GET', '/system'),
  me: () => request<UserProfile>('GET', '/me'),
  updateSettings: (patch: Partial<UserSettings> & { name?: string | null; email?: string | null }) =>
    request<UserProfile>('PUT', '/me/settings', patch),
  deleteMyData: () => request<{ deleted: number }>('DELETE', '/me/data'),
  seedDemo: () => request<{ conversations: number; commitments: number; notifications: number }>('POST', '/demo/seed'),

  conversations: () => request<ConversationSummary[]>('GET', '/conversations'),
  conversation: (id: string) => request<{ conversation: Conversation; commitments: CommitmentView[] }>('GET', `/conversations/${id}`),
  analyze: (body: {
    title?: string;
    text?: string;
    s3Key?: string;
    sourceType: Conversation['sourceType'];
    conversationDate: string;
    timezone: string;
    defaultProject?: string | null;
  }) => request<Conversation>('POST', '/conversations/analyze', body),
  retry: (id: string) => request<Conversation>('POST', `/conversations/${id}/retry`),
  saveCandidates: (id: string, commitments: ConfirmedCandidate[]) =>
    request<CommitmentView[]>('POST', `/conversations/${id}/commitments`, { commitments }),
  deleteConversation: (id: string, withCommitments: boolean) =>
    request<void>('DELETE', `/conversations/${id}${withCommitments ? '?withCommitments=true' : ''}`),

  commitments: (f: CommitmentFilters = {}) => request<CommitmentView[]>('GET', `/commitments${qs({ ...f })}`),
  createCommitment: (body: Partial<ConfirmedCandidate> & { person: string; description: string; conversationId?: string | null }) =>
    request<CommitmentView>('POST', '/commitments', body),
  updateCommitment: (
    id: string,
    patch: Partial<{ person: string; recipient: string | null; description: string; project: string | null; deadline: string | null; status: StoredStatus }>,
  ) => request<CommitmentView>('PATCH', `/commitments/${id}`, patch),
  draftFollowUp: (id: string, body: { tone: FollowUpTone; channel: FollowUpChannel }) =>
    request<FollowUpDraft>('POST', `/commitments/${id}/follow-up`, body),
  deleteCommitment: (id: string) => request<void>('DELETE', `/commitments/${id}`),

  projects: () => request<ProjectSummary[]>('GET', '/projects'),
  createProject: (name: string, description: string | null) => request<Project>('POST', '/projects', { name, description }),
  updateProject: (id: string, patch: { name?: string; description?: string | null }) => request<Project>('PATCH', `/projects/${id}`, patch),
  deleteProject: (id: string) => request<void>('DELETE', `/projects/${id}`),

  activity: (limit = 30) => request<Activity[]>('GET', `/activity?limit=${limit}`),
  notifications: () => request<AppNotification[]>('GET', '/notifications'),
  markRead: (ids?: string[]) => request<{ ok: true }>('POST', '/notifications/read', { ids }),
  scanDeadlines: () => request<{ scanned: number; notifications: number }>('POST', '/notifications/scan'),

  ask: (question: string) => request<AssistantAnswer>('POST', '/assistant/query', { question, timezone: browserTimezone }),

  presign: (fileName: string, contentType: string, size: number) =>
    request<{ uploadUrl: string; s3Key: string; headers: Record<string, string> }>('POST', '/uploads/presign', { fileName, contentType, size }),
  async upload(file: File): Promise<string> {
    const lower = file.name.toLowerCase();
    const contentType = lower.endsWith('.md')
      ? 'text/markdown'
      : lower.endsWith('.vtt')
        ? 'text/vtt'
        : lower.endsWith('.srt')
          ? 'application/x-subrip'
          : lower.endsWith('.csv')
            ? 'text/csv'
            : lower.endsWith('.png')
              ? 'image/png'
              : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
                ? 'image/jpeg'
                : lower.endsWith('.webp')
                  ? 'image/webp'
                  : lower.endsWith('.mp4')
                    ? 'video/mp4'
                    : lower.endsWith('.mov')
                      ? 'video/quicktime'
                      : lower.endsWith('.mp3')
                        ? 'audio/mpeg'
                        : lower.endsWith('.wav')
                          ? 'audio/wav'
                          : lower.endsWith('.m4a')
                            ? 'audio/m4a'
                            : lower.endsWith('.webm')
                              ? 'video/webm'
                              : lower.endsWith('.ogg')
                                ? 'audio/ogg'
                                : 'text/plain';
    const p = await api.presign(file.name, contentType, file.size);
    const res = await fetch(p.uploadUrl, { method: 'PUT', headers: p.headers, body: file });
    if (!res.ok) throw new ApiError(res.status, 'upload_failed', 'Upload failed');
    return p.s3Key;
  },
};

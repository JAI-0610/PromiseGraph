import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { StoredStatus } from '@promisegraph/shared';
import { api, type CommitmentFilters } from './api';
import { toast } from './toast';

export const qk = {
  system: ['system'] as const,
  me: ['me'] as const,
  commitments: (f: CommitmentFilters = {}) => ['commitments', f] as const,
  conversations: ['conversations'] as const,
  conversation: (id: string) => ['conversation', id] as const,
  projects: ['projects'] as const,
  activity: ['activity'] as const,
  notifications: ['notifications'] as const,
};

const LIVE_REFETCH_MS = 15_000;

export const useSystem = () => useQuery({ queryKey: qk.system, queryFn: api.system, staleTime: 5 * 60_000 });
export const useMe = () => useQuery({ queryKey: qk.me, queryFn: api.me, staleTime: 60_000 });
export const useCommitments = (f: CommitmentFilters = {}) =>
  useQuery({ queryKey: qk.commitments(f), queryFn: () => api.commitments(f), refetchInterval: LIVE_REFETCH_MS, refetchOnWindowFocus: true });
export const useConversations = () =>
  useQuery({ queryKey: qk.conversations, queryFn: api.conversations, refetchInterval: LIVE_REFETCH_MS, refetchOnWindowFocus: true });
export const useProjects = () =>
  useQuery({ queryKey: qk.projects, queryFn: api.projects, refetchInterval: LIVE_REFETCH_MS, refetchOnWindowFocus: true });
export const useActivity = () =>
  useQuery({ queryKey: qk.activity, queryFn: () => api.activity(40), refetchInterval: LIVE_REFETCH_MS, refetchOnWindowFocus: true });
export const useNotifications = () =>
  useQuery({ queryKey: qk.notifications, queryFn: api.notifications, refetchInterval: LIVE_REFETCH_MS, refetchOnWindowFocus: true });

/** Invalidate everything derived from commitments. */
export function useInvalidateAll() {
  const qc = useQueryClient();
  return () => {
    for (const key of ['commitments', 'projects', 'activity', 'notifications', 'conversations', 'conversation']) {
      qc.invalidateQueries({ queryKey: [key] });
    }
  };
}

export function useSetStatus() {
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: StoredStatus }) => api.updateCommitment(id, { status }),
    onSuccess: (c, { status }) => {
      invalidate();
      toast.success(
        status === 'completed' ? `Marked “${c.description}” as completed` : status === 'cancelled' ? `Cancelled “${c.description}”` : `Reopened “${c.description}”`,
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });
}

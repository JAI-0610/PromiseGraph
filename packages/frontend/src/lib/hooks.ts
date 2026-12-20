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

export const useSystem = () => useQuery({ queryKey: qk.system, queryFn: api.system, staleTime: 5 * 60_000 });
export const useMe = () => useQuery({ queryKey: qk.me, queryFn: api.me, staleTime: 60_000 });
export const useCommitments = (f: CommitmentFilters = {}) => useQuery({ queryKey: qk.commitments(f), queryFn: () => api.commitments(f) });
export const useConversations = () => useQuery({ queryKey: qk.conversations, queryFn: api.conversations });
export const useProjects = () => useQuery({ queryKey: qk.projects, queryFn: api.projects });
export const useActivity = () => useQuery({ queryKey: qk.activity, queryFn: () => api.activity(40) });
export const useNotifications = () => useQuery({ queryKey: qk.notifications, queryFn: api.notifications, refetchInterval: 60_000 });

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

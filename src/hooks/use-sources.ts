import { sources } from '@/api/sources';
import { queryKeys, queryClient } from '@/lib/query';
import type {
  CreateSourceData,
  SourceRealtimeData,
  SourceResponse,
  SourcesResponse,
} from '@/types/sources';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRealtime } from 'inngest/react';
import { useEffect } from 'react';

export const useSources = (workspaceId: string) => {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.sources.lists(workspaceId),
    queryFn: () => sources.list(workspaceId),
  });

  return {
    meta: data?.meta,
    data: data?.data,
    isLoading,
    isError,
    error,
  };
};

export const useSource = (workspaceId: string, id: string) => {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.sources.detail(workspaceId, id),
    queryFn: () => sources.get(workspaceId, id),
  });

  return {
    data: data?.data,
    isLoading,
    isError,
    error,
  };
};

export const useSourceRealtime = (workspaceId: string, id: string) => {
  const { connectionStatus, error, messages, reset, runStatus } = useRealtime({
    channel: `process-source:${id}`,
    enabled: Boolean(id),
    topics: ['status'] as const,
    token: async () => {
      const { data } = await sources.getRealtimeToken(workspaceId, id);
      return data.token;
    },
  });
  const realtimeData = messages.byTopic.status?.data as SourceRealtimeData | undefined;

  useEffect(() => {
    if (!id || !realtimeData) return;

    queryClient.setQueryData<SourceResponse>(
      queryKeys.sources.detail(workspaceId, id),
      c => c && { ...c, data: { ...c.data, ...realtimeData } }
    );

    queryClient.setQueryData<SourcesResponse>(
      queryKeys.sources.lists(workspaceId),
      c => c && { ...c, data: c.data.map(w => (w.id === id ? { ...w, ...realtimeData } : w)) }
    );
  }, [id, realtimeData, workspaceId]);

  return { realtimeData, connectionStatus, runStatus, error, reset };
};

export const useCreateSource = (workspaceId: string) =>
  useMutation({
    mutationFn: (data: CreateSourceData) => sources.create(workspaceId, data),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.sources.lists(workspaceId) }),
  });

export const useDeleteSource = (workspaceId: string) =>
  useMutation({
    mutationFn: (id: string) => sources.delete(workspaceId, id),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.sources.detail(workspaceId, id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.sources.lists(workspaceId) });
    },
  });

export const useDeleteSources = (workspaceId: string) =>
  useMutation({
    mutationFn: () => sources.deleteAll(workspaceId),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.sources.all(workspaceId) }),
  });

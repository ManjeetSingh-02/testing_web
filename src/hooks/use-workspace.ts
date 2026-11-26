import { workspaces } from '@/api/workspaces';
import { queryKeys, queryClient } from '@/lib/query';
import type {
  CreateWorkspaceData,
  UpdateWorkspaceData,
  WorkspaceResponse,
  WorkspacesResponse,
} from '@/types/workspaces';
import { useMutation, useQuery } from '@tanstack/react-query';

export const useWorkspaces = () => {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.workspaces.lists(),
    queryFn: () => workspaces.list(),
  });

  return {
    meta: data?.meta,
    data: data?.data,
    isLoading,
    isError,
    error,
  };
};

export const useWorkspace = (id: string) => {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.workspaces.detail(id),
    queryFn: () => workspaces.get(id),
  });

  return {
    data: data?.data,
    isLoading,
    isError,
    error,
  };
};

export const useCreateWorkspace = () =>
  useMutation({
    mutationFn: (data: CreateWorkspaceData) => workspaces.create(data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.lists() }),
  });

export const useUpdateWorkspace = () =>
  useMutation({
    mutationFn: (data: { id: string; data: UpdateWorkspaceData }) =>
      workspaces.update(data.id, data.data),
    onSuccess: (_, { id, data: u }) => {
      queryClient.setQueryData<WorkspaceResponse>(
        queryKeys.workspaces.detail(id),
        c => c && { ...c, data: { ...c.data, ...u } }
      );

      queryClient.setQueryData<WorkspacesResponse>(
        queryKeys.workspaces.lists(),
        c => c && { ...c, data: c.data.map(w => (w.id === id ? { ...w, ...u } : w)) }
      );
    },
  });

export const useDeleteWorkspace = () =>
  useMutation({
    mutationFn: (id: string) => workspaces.delete(id),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.workspaces.detail(id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.lists() });
    },
  });

export const useDeleteWorkspaces = () =>
  useMutation({
    mutationFn: () => workspaces.deleteAll(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.all }),
  });

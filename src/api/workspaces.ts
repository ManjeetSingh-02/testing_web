import { axiosInstance } from '@/lib/axios';
import type {
  CreateWorkspaceData,
  CreateWorkspaceResponse,
  UpdateWorkspaceData,
  WorkspaceResponse,
  WorkspacesResponse,
} from '@/types/workspaces';

export const workspaces = {
  list: async () => {
    const { data } = await axiosInstance.get<WorkspacesResponse>('/workspaces');
    return data;
  },

  get: async (id: string) => {
    const { data } = await axiosInstance.get<WorkspaceResponse>(`/workspaces/${id}`);
    return data;
  },

  create: async (data: CreateWorkspaceData) => {
    const { data: response } = await axiosInstance.post<CreateWorkspaceResponse>(
      '/workspaces',
      data
    );
    return response;
  },

  update: async (id: string, data: UpdateWorkspaceData) => {
    return await axiosInstance.patch<void>(`/workspaces/${id}`, data);
  },

  deleteAll: async () => {
    return await axiosInstance.delete<void>('/workspaces');
  },

  delete: async (id: string) => {
    return await axiosInstance.delete<void>(`/workspaces/${id}`);
  },
};

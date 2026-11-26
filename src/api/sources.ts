import { axiosInstance } from '@/lib/axios';
import type { RealtimeTokenResponse } from '@/types/common';
import type {
  CreateSourceData,
  CreateSourceResponse,
  SourceResponse,
  SourcesResponse,
} from '@/types/sources';

export const sources = {
  list: async (workspaceId: string) => {
    const { data } = await axiosInstance.get<SourcesResponse>(`/workspaces/${workspaceId}/sources`);
    return data;
  },

  get: async (workspaceId: string, sourceId: string) => {
    const { data } = await axiosInstance.get<SourceResponse>(
      `/workspaces/${workspaceId}/sources/${sourceId}`
    );
    return data;
  },

  getRealtimeToken: async (workspaceId: string, sourceId: string) => {
    const { data } = await axiosInstance.get<RealtimeTokenResponse>(
      `/workspaces/${workspaceId}/sources/${sourceId}/realtime`
    );
    return data;
  },

  create: async (workspaceId: string, source: CreateSourceData) => {
    if (source.type === 'PDF') {
      const formData = new FormData();
      formData.append('title', source.title);
      formData.append('type', source.type);
      formData.append('file', source.file);

      const { data } = await axiosInstance.post<CreateSourceResponse>(
        `/workspaces/${workspaceId}/sources`,
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' } }
      );
      return data;
    }

    const { data } = await axiosInstance.post<CreateSourceResponse>(
      `/workspaces/${workspaceId}/sources`,
      source
    );
    return data;
  },

  deleteAll: async (workspaceId: string) => {
    return await axiosInstance.delete<void>(`/workspaces/${workspaceId}/sources`);
  },

  delete: async (workspaceId: string, sourceId: string) => {
    return await axiosInstance.delete<void>(`/workspaces/${workspaceId}/sources/${sourceId}`);
  },
};

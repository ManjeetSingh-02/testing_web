import { axiosInstance } from '@/lib/axios';
import type { RealtimeTokenResponse } from '@/types/common';
import type {
  ConversationMessagesResponse,
  ConversationsResponse,
  CreateConversationResponse,
  CreateMessageData,
} from '@/types/conversations';

export const conversations = {
  list: async (workspaceId: string) => {
    const { data } = await axiosInstance.get<ConversationsResponse>(
      `/workspaces/${workspaceId}/conversations`
    );
    return data;
  },

  create: async (workspaceId: string) => {
    const { data } = await axiosInstance.post<CreateConversationResponse>(
      `/workspaces/${workspaceId}/conversations`
    );
    return data;
  },

  deleteAll: async (workspaceId: string) => {
    return await axiosInstance.delete<void>(`/workspaces/${workspaceId}/conversations`);
  },

  delete: async (workspaceId: string, conversationId: string) => {
    return await axiosInstance.delete<void>(
      `/workspaces/${workspaceId}/conversations/${conversationId}`
    );
  },

  getMessages: async (workspaceId: string, conversationId: string) => {
    const { data } = await axiosInstance.get<ConversationMessagesResponse>(
      `/workspaces/${workspaceId}/conversations/${conversationId}`
    );
    return data;
  },

  getRealtimeToken: async (workspaceId: string, conversationId: string) => {
    const { data } = await axiosInstance.get<RealtimeTokenResponse>(
      `/workspaces/${workspaceId}/conversations/${conversationId}/realtime`
    );
    return data;
  },

  sendMessage: async (workspaceId: string, conversationId: string, data: CreateMessageData) => {
    return await axiosInstance.post<void>(
      `/workspaces/${workspaceId}/conversations/${conversationId}`,
      data
    );
  },
};

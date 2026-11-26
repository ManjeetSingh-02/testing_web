import { conversations } from '@/api/conversations';
import { queryKeys, queryClient } from '@/lib/query';
import type {
  ConversationRealtimeData,
  ConversationsResponse,
  CreateMessageData,
} from '@/types/conversations';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRealtime } from 'inngest/react';
import { useEffect, useMemo } from 'react';

type ConversationDataEvent = {
  title?: string;
  message?: {
    id: string;
    token: string;
  };
};

export const useConversations = (workspaceId: string) => {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.conversations.lists(workspaceId),
    queryFn: () => conversations.list(workspaceId),
  });

  return {
    meta: data?.meta,
    data: data?.data,
    isLoading,
    isError,
    error,
  };
};

export const useConversation = (workspaceId: string, conversationId: string) => {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.conversations.messages(workspaceId, conversationId),
    queryFn: () => conversations.getMessages(workspaceId, conversationId),
  });

  return {
    data: data?.data,
    isLoading,
    isError,
    error,
  };
};

export const useConversationRealtime = (workspaceId: string, conversationId: string) => {
  const { messages, connectionStatus } = useRealtime({
    channel: `generate-conversation-message:${conversationId}`,
    enabled: Boolean(workspaceId && conversationId),
    topics: ['data', 'status'] as const,
    token: async () => {
      const { data } = await conversations.getRealtimeToken(workspaceId, conversationId);

      return data.token;
    },
    historyLimit: null,
    bufferInterval: 50,
  });

  const realtimeData = useMemo<ConversationRealtimeData | undefined>(() => {
    let title: string | undefined;
    let message: { id: string; token: string } | undefined;

    for (const event of messages.all) {
      if (event.kind === 'run' || event.topic !== 'data') continue;

      const eventData = event.data as ConversationDataEvent;

      if (eventData.title !== undefined) {
        title = eventData.title;
      }

      if (eventData.message) {
        if (message?.id === eventData.message.id) {
          message.token += eventData.message.token;
        } else {
          message = { ...eventData.message };
        }
      }
    }

    const status = (
      messages.byTopic.status?.data as
        { status: NonNullable<ConversationRealtimeData['status']> } | undefined
    )?.status;

    let data: ConversationRealtimeData['data'];

    if (title !== undefined && message !== undefined) {
      data = { title, message };
    } else if (title !== undefined) {
      data = { title };
    } else if (message !== undefined) {
      data = { message };
    }

    if (status !== undefined && data !== undefined) {
      return { status, data };
    }

    if (status !== undefined) {
      return { status };
    }

    if (data !== undefined) {
      return { data };
    }

    return undefined;
  }, [messages.all, messages.byTopic.status?.data]);

  // Update the conversation list only when title or status changes.
  useEffect(() => {
    const title = realtimeData?.data?.title;
    const status = realtimeData?.status;

    if (title === undefined && status === undefined) return;

    queryClient.setQueryData<ConversationsResponse>(
      queryKeys.conversations.lists(workspaceId),
      old => {
        if (!old) return old;

        return {
          ...old,
          data: old.data.map(conversation =>
            conversation.id === conversationId
              ? {
                  ...conversation,
                  ...(title !== undefined && { title }),
                  ...(status !== undefined && { status }),
                }
              : conversation
          ),
        };
      }
    );
  }, [conversationId, workspaceId, realtimeData?.data?.title, realtimeData?.status]);

  // Refetch persisted messages when a new terminal status event arrives.
  const statusEvent = messages.byTopic.status;

  const status = (
    statusEvent?.data as { status: NonNullable<ConversationRealtimeData['status']> } | undefined
  )?.status;

  useEffect(() => {
    if (status !== 'READY' && status !== 'ERROR') return;

    queryClient.invalidateQueries({
      queryKey: queryKeys.conversations.messages(workspaceId, conversationId),
    });
  }, [conversationId, workspaceId, statusEvent, status]);

  return {
    realtimeData,
    connectionStatus,
  };
};

export const useCreateConversation = (workspaceId: string) =>
  useMutation({
    mutationFn: () => conversations.create(workspaceId),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.conversations.lists(workspaceId) }),
  });

export const useDeleteConversation = (workspaceId: string) =>
  useMutation({
    mutationFn: (id: string) => conversations.delete(workspaceId, id),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.conversations.messages(workspaceId, id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.conversations.lists(workspaceId) });
    },
  });

export const useDeleteConversations = (workspaceId: string) =>
  useMutation({
    mutationFn: () => conversations.deleteAll(workspaceId),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.conversations.all(workspaceId) }),
  });

export const useCreateMessage = (workspaceId: string, conversationId: string) =>
  useMutation({
    mutationFn: (data: CreateMessageData) =>
      conversations.sendMessage(workspaceId, conversationId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.conversations.messages(workspaceId, conversationId),
      });

      queryClient.invalidateQueries({
        queryKey: queryKeys.conversations.lists(workspaceId),
      });
    },
  });

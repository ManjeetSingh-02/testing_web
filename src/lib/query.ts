import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
    },
  },
});

export const queryKeys = {
  workspaces: {
    all: ['workspaces'] as const,
    lists: () => [...queryKeys.workspaces.all, 'list'] as const,
    detail: (workspaceId: string) => [...queryKeys.workspaces.all, 'detail', workspaceId] as const,
  },

  sources: {
    all: (workspaceId: string) => ['workspaces', workspaceId, 'sources'] as const,
    lists: (workspaceId: string) => [...queryKeys.sources.all(workspaceId), 'list'] as const,
    detail: (workspaceId: string, sourceId: string) =>
      [...queryKeys.sources.all(workspaceId), 'detail', sourceId] as const,
  },

  conversations: {
    all: (workspaceId: string) => ['workspaces', workspaceId, 'conversations'] as const,
    lists: (workspaceId: string) => [...queryKeys.conversations.all(workspaceId), 'list'] as const,
    messages: (workspaceId: string, conversationId: string) =>
      [...queryKeys.conversations.all(workspaceId), conversationId, 'messages'] as const,
  },
};

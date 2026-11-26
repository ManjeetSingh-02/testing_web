import type { ApiResponse } from './common';
import type { UIMessage } from 'ai';

type Conversation = {
  id: string;
  title: string;
  status: 'GENERATING' | 'READY' | 'ERROR';
  updatedAt: string;
};

export type ConversationsResponse = ApiResponse<Conversation[], { total: number }>;

export type CreateConversationResponse = ApiResponse<Pick<Conversation, 'id'>>;

type ConversationMessage = {
  id: string;
  role: 'USER' | 'ASSISTANT';
  parts: UIMessage['parts'];
};

export type ConversationRealtimeData = {
  status?: Exclude<Conversation['status'], 'GENERATING'>;
  data?: {
    title?: string;
    message?: {
      id: string;
      token: string;
    };
  } & ({ title: string } | { message: { id: string; token: string } });
} & (
  | { status: Exclude<Conversation['status'], 'GENERATING'> }
  | {
      data: {
        title?: string;
        message?: {
          id: string;
          token: string;
        };
      } & ({ title: string } | { message: { id: string; token: string } });
    }
);

export type ConversationMessagesResponse = ApiResponse<ConversationMessage[]>;

export type CreateMessageData = {
  message: Omit<UIMessage, 'role'> & { role: 'user' };
};

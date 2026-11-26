import type { Realtime } from 'inngest';

export type ApiResponse<T, M = undefined> = {
  success: true;
  message: string;
  data: T;
  meta?: M;
};

export type RealtimeTokenResponse = ApiResponse<{
  token: Realtime.Subscribe.ClientToken;
}>;

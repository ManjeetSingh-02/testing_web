import type { ApiResponse } from './common';

type Source = {
  id: string;
  type: 'PDF' | 'WEBSITE' | 'TEXT';
  title: string;
  status: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED';
  updatedAt: string;
  createdAt: string;
};

export type SourcesResponse = ApiResponse<Source[], { total: number }>;

export type SourceResponse = ApiResponse<
  Source & {
    content: string | null;
    cloudinaryPublicId: string | null;
    url: string | null;
  }
>;

export type SourceRealtimeData = { status: Exclude<Source['status'], 'PENDING'> };

export type CreateSourceResponse = ApiResponse<Pick<Source, 'id'>>;

export type CreateSourceData = { title: string } & (
  { type: 'PDF'; file: File } | { type: 'WEBSITE'; url: string } | { type: 'TEXT'; content: string }
);

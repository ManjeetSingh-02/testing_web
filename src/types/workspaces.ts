import type { ApiResponse } from './common';

type Workspace = {
  id: string;
  title: string;
  description: string | null;
  updatedAt: string;
  createdAt: string;
};

export type WorkspacesResponse = ApiResponse<Workspace[], { total: number }>;

export type WorkspaceResponse = ApiResponse<Workspace>;

export type CreateWorkspaceResponse = ApiResponse<Pick<Workspace, 'id'>>;

export type CreateWorkspaceData = Pick<Workspace, 'title'> & {
  description?: string;
};

export type UpdateWorkspaceData = Partial<CreateWorkspaceData> &
  ({ title: string } | { description: string });

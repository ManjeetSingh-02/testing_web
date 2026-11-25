import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/(app)/workspaces/')({
  component: () => <div>Hi Workspaces</div>,
});

import { NotFound } from '@/components/not-found';
import { authClient } from '@/lib/auth-client';
import { pageTitle } from '@/utils/title';
import { createRootRouteWithContext, HeadContent, Outlet } from '@tanstack/react-router';

type RouterContext = {
  session: Awaited<ReturnType<typeof authClient.useSession>>['data'];
};

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({ meta: [{ title: pageTitle() }] }),
  component: () => (
    <>
      <HeadContent />
      <Outlet />
    </>
  ),
  notFoundComponent: () => <NotFound type="Page" />,
});

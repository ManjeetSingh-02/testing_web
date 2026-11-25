import { Toaster } from '@/components/ui/toast';
import { authClient } from '@/lib/auth-client';
import { queryClient } from '@/lib/query';
import { ThemeProvider } from '@/providers/theme-provider';
import { routeTree } from '@/routeTree.gen';
import { useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { IconLoader2 } from '@tabler/icons-react';
import { createRouter, RouterProvider } from '@tanstack/react-router';

// Create a new router instance
const router = createRouter({
  routeTree,
  context: { session: null },
});

// Register the router instance for type safety
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

export default function App() {
  const { data: session, isPending } = authClient.useSession();

  useEffect(() => {
    if (!isPending) router.invalidate();
  }, [session, isPending]);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        {isPending ? (
          <div className="flex min-h-screen items-center justify-center">
            <IconLoader2 className="animate-spin" />
          </div>
        ) : (
          <RouterProvider
            router={router}
            context={{ session }}
          />
        )}
        <Toaster />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

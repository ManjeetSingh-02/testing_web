import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { authClient } from '@/lib/auth-client';
import { IconBooks, IconLoader2, IconBrandGoogle } from '@tabler/icons-react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useState } from 'react';

export const Route = createFileRoute('/(auth)/')({
  beforeLoad: async ({ context }) => {
    if (context.session) throw redirect({ to: '/workspaces' });
  },
  component: function Login() {
    const [isSigningIn, setIsSigningIn] = useState(false);

    async function handleGoogleSignIn() {
      try {
        setIsSigningIn(true);

        await authClient.signIn.social({
          provider: 'google',
          callbackURL: window.location.origin,
        });
      } catch {
        toast.add({
          title: 'Failed to sign in',
          type: 'error',
          timeout: 3000,
        });
      } finally {
        setIsSigningIn(false);
      }
    }

    return (
      <section className="flex min-h-full flex-col items-center justify-center gap-4 px-4 text-center">
        <IconBooks />
        <p className="text-muted-foreground text-sm font-semibold tracking-[0.2em] uppercase">
          Welcome to Knowledge Book LM
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">Create your workspaces</h1>
        <p className="text-muted-foreground max-w-sm">
          Sign in or create an account to start working with Knowledge Book LM.
        </p>
        <Button
          onClick={handleGoogleSignIn}
          size="lg"
          disabled={isSigningIn}
        >
          {isSigningIn ? <IconLoader2 className="animate-spin" /> : <IconBrandGoogle />}
          <span>Continue with Google</span>
        </Button>
      </section>
    );
  },
});

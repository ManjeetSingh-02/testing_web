import { createAuthClient } from 'better-auth/react';

export const authClient = createAuthClient({
  baseURL: 'http://localhost:3000/api/auth',
});

export async function signin() {
  return await authClient.signIn.social({
    provider: 'google',
    callbackURL: window.location.origin,
  });
}

export async function signout() {
  return await authClient.signOut();
}

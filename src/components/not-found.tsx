import { Button } from '@/components/ui/button';
import { Link } from '@tanstack/react-router';
import { IconAlertTriangle, IconHome } from '@tabler/icons-react';

export function NotFound() {
  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-4 px-4 text-center">
      <IconAlertTriangle />
      <p className="text-muted-foreground text-sm font-semibold tracking-[0.2em] uppercase">
        Welcome to Knowledge Book LM
      </p>
      <h1 className="text-3xl font-semibold tracking-tight">404 - Not Found</h1>
      <p className="text-muted-foreground max-w-sm">
        The resource you are looking for doesn't exist.
      </p>
      <Link to="/">
        <Button size="lg">
          <IconHome />
          <span>Back to Home</span>
        </Button>
      </Link>
    </section>
  );
}

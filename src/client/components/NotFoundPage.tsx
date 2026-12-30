import { Link } from "@tanstack/react-router";
import { EmptyState } from "@/client/components/EmptyState";
import { Button } from "@/client/components/ui/button";

/** What a page shows for something that isn't there, or isn't the member's. */
export function NotFoundPage({ title }: { title: string }) {
  return (
    <EmptyState
      kind="filtered"
      title={title}
      action={
        <Button variant="outline" nativeButton={false} render={<Link to="/" />}>
          New chat
        </Button>
      }
    />
  );
}

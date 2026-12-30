import { createFileRoute } from "@tanstack/react-router";
import { Composer } from "@/client/components/Composer";
import { PageHeader } from "@/client/components/PageHeader";
import { APP_NAME } from "@/shared/app";

export const Route = createFileRoute("/_app/")({
  head: () => ({ meta: [{ title: APP_NAME }] }),
  component: NewChat,
});

function NewChat() {
  return (
    <>
      <PageHeader title="New chat" />
      <Composer autoFocus />
    </>
  );
}

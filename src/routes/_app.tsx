import { Outlet, createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/client/components/AppShell";
import { ChatSidebar } from "@/client/components/ChatSidebar";
import { getSidebar } from "@/serverFunctions/chats";

// Every page sits in the shell with the member's chats and projects beside it.
export const Route = createFileRoute("/_app")({
  loader: () => getSidebar({ data: {} }),
  component: Layout,
});

function Layout() {
  const { chats, projects } = Route.useLoaderData();
  return (
    <AppShell sidebar={<ChatSidebar chats={chats} projects={projects} />}>
      <Outlet />
    </AppShell>
  );
}

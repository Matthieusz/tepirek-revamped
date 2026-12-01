import { createFileRoute, getRouteApi } from "@tanstack/react-router";

import { ownBannersQueryOptions } from "@/features/banners/banner-queries";
import BannersPage from "@/routes/dashboard/-components/banners-page";

const routeApi = getRouteApi("/dashboard/banners");

const BannersRoute = () => {
  const { session } = routeApi.useRouteContext();

  return <BannersPage session={session} />;
};

export const Route = createFileRoute("/dashboard/banners")({
  component: BannersRoute,
  loader: async ({ context }) => {
    await context.queryClient.query(ownBannersQueryOptions());
  },
  staticData: {
    crumb: "Banery",
  },
});

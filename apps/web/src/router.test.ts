import { setupServer } from "msw/node";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { getRouter } from "@/router";

const routers: ReturnType<typeof getRouter>[] = [];

afterEach(() => {
  for (const router of routers.splice(0)) {
    router.options.context.queryClient.clear();
  }
});

describe("router QueryClient ownership", () => {
  it("gives loaders and React the same wrapped client", () => {
    const router = getRouter();
    routers.push(router);

    expect(router.options.context.queryClient).toBeDefined();
    expect(router.options.Wrap).toEqual(expect.any(Function));
  });

  it("constructs without starting network requests", async () => {
    const requests: string[] = [];
    const server = setupServer();
    server.events.on("request:start", ({ request }) => {
      requests.push(request.url);
    });
    server.listen({ onUnhandledFrame: "error" });

    try {
      routers.push(getRouter());
      await Promise.resolve();
      expect(requests).toEqual([]);
    } finally {
      server.close();
    }
  });

  it("does not share cache between router instances", () => {
    const firstRouter = getRouter();
    const secondRouter = getRouter();
    routers.push(firstRouter, secondRouter);

    const firstClient = firstRouter.options.context.queryClient;
    const secondClient = secondRouter.options.context.queryClient;
    firstClient.setQueryData(["private-data"], { owner: "first" });

    expect(firstClient.getQueryData(["private-data"])).toEqual({
      owner: "first",
    });
    expect(secondClient.getQueryData(["private-data"])).toBeUndefined();
    expect(firstClient).not.toBe(secondClient);
  });
});

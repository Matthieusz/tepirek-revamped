import { describe, expect, it as effectIt } from "@effect/vitest";
import { buildBetterAuthServiceLayer } from "@tepirek-revamped/auth";
import { user } from "@tepirek-revamped/db/schema/auth";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { HttpServer } from "effect/http";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";

import { buildApiLiveLayerFromValues } from "./server/effect-app.ts";
import { AppHttpApiLayer } from "./server/http-api-handlers.ts";
import { AnnouncementStore } from "./services/announcement/announcement-store.ts";
import { ApplicationDependencyUnavailable } from "./services/application-errors.ts";
import {
  FirecrawlClientService,
  FirecrawlRequestFailed,
} from "./services/squad-builder/firecrawl-client.ts";
import { testAuth } from "./test/integration/auth.ts";
import {
  createHero,
  createVerifiedMember,
} from "./test/integration/builders.ts";
import { testDatabaseUrl, testDb } from "./test/integration/database.ts";
import { integrationHandler } from "./test/integration/http-handler.ts";
import type { IntegrationHandler } from "./test/integration/http-handler.ts";
import { testSecureRandomLayer } from "./test/integration/secure-random.ts";

const apiLiveLayer = buildApiLiveLayerFromValues({
  databaseUrl: testDatabaseUrl,
  discordGuildId: "test-discord-server-id",
  firecrawl: {
    apiKey: Redacted.make("test-firecrawl-api-key"),
    monthlyRequestBudget: 900,
    perUserMonthlyRequestBudget: 100,
  },
});

const appHttpApiLayer = AppHttpApiLayer.pipe(
  Layer.provideMerge(apiLiveLayer),
  Layer.provideMerge(buildBetterAuthServiceLayer(testAuth)),
  Layer.provideMerge(testSecureRandomLayer),
  Layer.provide(HttpServer.layerServices)
);

const withAppHttpApi = <A>(
  runWith: (appHttpApi: IntegrationHandler) => Promise<A>
) =>
  Effect.gen(function* acquireAppHttpApi() {
    const appHttpApi = yield* integrationHandler(appHttpApiLayer);

    return yield* Effect.promise(async () => await runWith(appHttpApi));
  });

const requestHttpApi = async (
  appHttpApi: IntegrationHandler,
  path: string,
  init?: RequestInit
) =>
  await appHttpApi.handler(new Request(`http://localhost:3000${path}`, init));

const sensitivePersistenceCause = new Error(
  "DatabaseError: relation users does not exist at postgres://admin:secret@database.internal/app"
);

const failingAnnouncementStoreLayer = Layer.succeed(
  AnnouncementStore,
  AnnouncementStore.of({
    create: () =>
      Effect.fail(
        new ApplicationDependencyUnavailable({
          cause: sensitivePersistenceCause,
          operation: "createAnnouncement",
        })
      ),
    delete: () =>
      Effect.fail(
        new ApplicationDependencyUnavailable({
          cause: sensitivePersistenceCause,
          operation: "deleteAnnouncement",
        })
      ),
    list: () =>
      Effect.fail(
        new ApplicationDependencyUnavailable({
          cause: sensitivePersistenceCause,
          operation: "listAnnouncements",
        })
      ),
  })
);

const failingProfilePreviewLayer = Layer.succeed(
  FirecrawlClientService,
  FirecrawlClientService.of({
    scrapeProfileHtml: (profileId) =>
      Effect.fail(
        new FirecrawlRequestFailed({
          cause: new Error(
            "FetchError: https://provider.example/profile?token=secret"
          ),
          profileId,
        })
      ),
    scrapeUrlHtml: () =>
      Effect.die(new Error("URL scraping is not used by this test")),
  })
);

const failingAnnouncementHttpApiLayer = AppHttpApiLayer.pipe(
  Layer.provideMerge(
    Layer.merge(failingAnnouncementStoreLayer, failingProfilePreviewLayer)
  ),
  Layer.provideMerge(apiLiveLayer),
  Layer.provideMerge(buildBetterAuthServiceLayer(testAuth)),
  Layer.provideMerge(testSecureRandomLayer),
  Layer.provide(HttpServer.layerServices)
);

const perUserBudgetApiLiveLayer = buildApiLiveLayerFromValues({
  databaseUrl: testDatabaseUrl,
  discordGuildId: "test-discord-server-id",
  firecrawl: {
    apiKey: Redacted.make("test-firecrawl-api-key"),
    monthlyRequestBudget: 900,
    perUserMonthlyRequestBudget: 1,
  },
});

const perUserBudgetHttpApiLayer = AppHttpApiLayer.pipe(
  Layer.provideMerge(
    Layer.merge(perUserBudgetApiLiveLayer, failingProfilePreviewLayer)
  ),
  Layer.provideMerge(buildBetterAuthServiceLayer(testAuth)),
  Layer.provideMerge(testSecureRandomLayer),
  Layer.provide(HttpServer.layerServices)
);

const withPerUserBudgetHttpApi = <A>(
  runWith: (appHttpApi: IntegrationHandler) => Promise<A>
) =>
  Effect.gen(function* acquirePerUserBudgetHttpApi() {
    const appHttpApi = yield* integrationHandler(perUserBudgetHttpApiLayer);

    return yield* Effect.promise(async () => await runWith(appHttpApi));
  });

const withFailingAnnouncementHttpApi = <A>(
  runWith: (appHttpApi: IntegrationHandler) => Promise<A>
) =>
  Effect.gen(function* acquireFailingAnnouncementHttpApi() {
    const appHttpApi = yield* integrationHandler(
      failingAnnouncementHttpApiLayer
    );

    return yield* Effect.promise(async () => await runWith(appHttpApi));
  });

const createSignedInAdmin = async (name: string) => {
  const email = `${name}@example.com`;

  const response = await testAuth.handler(
    new Request("http://localhost:3000/api/auth/sign-up/email", {
      body: JSON.stringify({
        email,
        name,
        password: "super-secret-password",
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    })
  );

  if (!response.ok) {
    throw new Error(`sign up failed: ${await response.text()}`);
  }

  const [createdUser] = await testDb
    .update(user)
    .set({ role: "admin", verified: true })
    .where(eq(user.email, email))
    .returning();

  if (!createdUser) {
    throw new Error("Expected sign up to create a user");
  }

  const cookie = response.headers.get("set-cookie");

  if (cookie === null || cookie.length === 0) {
    throw new Error("Expected sign up to create a session cookie");
  }

  return { cookie, id: createdUser.id };
};

const jsonPost = (
  body: Parameters<typeof JSON.stringify>[0],
  cookie: string
) => ({
  body: JSON.stringify(body),
  headers: { "Content-Type": "application/json", Cookie: cookie },
  method: "POST",
});

const authenticatedGet = (cookie: string) => ({
  headers: { Cookie: cookie },
  method: "GET",
});

describe("Effect HttpApi routes", () => {
  effectIt.effect("redacts persistence causes from route responses", () =>
    withFailingAnnouncementHttpApi(async (appHttpApi) => {
      const { cookie } = await createSignedInAdmin("redaction-admin");

      const response = await appHttpApi.handler(
        new Request("http://localhost:3000/announcements", {
          ...authenticatedGet(cookie),
        })
      );

      expect(response.status).toBe(500);
      const responseBody = await response.text();
      expect(responseBody).toContain("AnnouncementPersistenceUnavailable");
      expect(responseBody).toContain("listAnnouncements");
      expect(responseBody).not.toContain("cause");
      expect(responseBody).not.toContain("DatabaseError");
      expect(responseBody).not.toContain("postgres://");
      expect(responseBody).not.toContain("secret");
      expect(responseBody).not.toContain("database.internal");
    })
  );

  effectIt.effect("redacts upstream causes from route responses", () =>
    withFailingAnnouncementHttpApi(async (appHttpApi) => {
      const { cookie } = await createSignedInAdmin("upstream-redaction-admin");

      const response = await appHttpApi.handler(
        new Request(
          "http://localhost:3000/squad-builder/account-imports/preview-profile",
          jsonPost(
            { profileUrl: "https://www.margonem.pl/profile/view,123" },
            cookie
          )
        )
      );

      expect(response.status).toBe(502);
      const responseBody = await response.text();
      expect(responseBody).toContain("SquadBuilderUpstreamUnavailable");
      expect(responseBody).toContain("FirecrawlRequestFailed");
      expect(responseBody).not.toContain("cause");
      expect(responseBody).not.toContain("FetchError");
      expect(responseBody).not.toContain("provider.example");
      expect(responseBody).not.toContain("token");
      expect(responseBody).not.toContain("secret");
    })
  );

  effectIt.effect("maps per-user Firecrawl exhaustion to HTTP 429", () =>
    withPerUserBudgetHttpApi(async (appHttpApi) => {
      const { cookie, id } = await createSignedInAdmin(
        "per-user-budget-redaction-admin"
      );

      const request = async () =>
        await appHttpApi.handler(
          new Request(
            "http://localhost:3000/squad-builder/account-imports/preview-profile",
            jsonPost(
              { profileUrl: "https://www.margonem.pl/profile/view,123" },
              cookie
            )
          )
        );

      const firstResponse = await request();
      expect(firstResponse.status).toBe(502);
      const secondResponse = await request();

      expect(secondResponse.status).toBe(429);
      const responseBody = await secondResponse.text();
      expect(responseBody).toContain("SquadBuilderRateLimited");
      expect(responseBody).not.toContain("cause");
      expect(responseBody).not.toContain("postgres");
      expect(responseBody).not.toContain(id);
    })
  );

  effectIt.effect(
    "serves bet routes through the final HttpApi handler seam",
    () =>
      withAppHttpApi(async (appHttpApi) => {
        const admin = await createSignedInAdmin("bet-admin");
        const member = await createVerifiedMember({ id: "bet-member" });
        const hero = await createHero({ name: "Bet Hero" });
        const { cookie } = admin;

        const createResponse = await requestHttpApi(
          appHttpApi,
          "/bet",
          jsonPost({ heroId: hero.id, userIds: [member.id] }, cookie)
        );

        expect(createResponse.status).toBe(200);
        await expect(createResponse.json()).resolves.toMatchObject({
          createdBy: admin.id,
          heroId: hero.id,
          memberCount: 1,
        });

        const listResponse = await requestHttpApi(
          appHttpApi,
          "/bet",
          authenticatedGet(cookie)
        );

        expect(listResponse.status).toBe(200);
        await expect(listResponse.json()).resolves.toMatchObject([
          { heroId: hero.id, heroName: "Bet Hero", memberCount: 1 },
        ]);
      })
  );

  effectIt.effect(
    "serves ranking routes through the final HttpApi handler seam",
    () =>
      withAppHttpApi(async (appHttpApi) => {
        const admin = await createSignedInAdmin("ranking-admin");
        const member = await createVerifiedMember({ id: "ranking-member" });
        const hero = await createHero({ name: "Ranking Hero" });
        const { cookie } = admin;

        await requestHttpApi(
          appHttpApi,
          "/bet",
          jsonPost({ heroId: hero.id, userIds: [member.id] }, cookie)
        );

        const response = await requestHttpApi(
          appHttpApi,
          "/ranking/hero-stats",
          jsonPost({ heroId: hero.id }, cookie)
        );

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toEqual({
          currentPointWorth: 0,
          heroId: hero.id,
          heroName: "Ranking Hero",
          totalBets: 1,
          totalPoints: 20,
        });

        const rankingResponse = await requestHttpApi(
          appHttpApi,
          "/ranking",
          jsonPost({ heroId: hero.id }, cookie)
        );

        expect(rankingResponse.status).toBe(200);
        await expect(rankingResponse.json()).resolves.toMatchObject({
          pointWorth: 0,
          ranking: [
            {
              totalBets: 1,
              totalEarnings: "0.00",
              totalPoints: "20.00",
              userId: member.id,
            },
          ],
          totalBets: 1,
        });
      })
  );

  effectIt.effect(
    "serves vault routes through the final HttpApi handler seam",
    () =>
      withAppHttpApi(async (appHttpApi) => {
        const admin = await createSignedInAdmin("vault-admin");
        const member = await createVerifiedMember({ id: "vault-member" });
        const hero = await createHero({ name: "Vault Hero" });
        const { cookie } = admin;

        await requestHttpApi(
          appHttpApi,
          "/bet",
          jsonPost({ heroId: hero.id, userIds: [member.id] }, cookie)
        );

        const distributeResponse = await requestHttpApi(
          appHttpApi,
          "/vault/distribute-gold",
          jsonPost({ goldAmount: 100_000_000, heroId: hero.id }, cookie)
        );

        expect(distributeResponse.status).toBe(200);
        await expect(distributeResponse.json()).resolves.toMatchObject({
          goldAmount: 100_000_000,
          heroId: hero.id,
          heroName: "Vault Hero",
          pointWorth: 5_000_000,
          success: true,
          totalPoints: 20,
          usersUpdated: 1,
        });

        const vaultResponse = await requestHttpApi(
          appHttpApi,
          "/vault",
          jsonPost({}, cookie)
        );

        expect(vaultResponse.status).toBe(200);
        await expect(vaultResponse.json()).resolves.toMatchObject([
          { totalEarnings: "100000000.00", userId: member.id },
        ]);
      })
  );
});

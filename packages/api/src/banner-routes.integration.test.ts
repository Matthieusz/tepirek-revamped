import { describe, expect, it as effectIt } from "@effect/vitest";
import { buildBetterAuthServiceLayer } from "@tepirek-revamped/auth";
import { user } from "@tepirek-revamped/db/schema/auth";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { HttpRouter, HttpServer } from "effect/http";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { MAX_BANNERS_PER_USER } from "./domain/banner/banner-image.ts";
import {
  BannerListResponse,
  BannerSummary,
} from "./protocol/banner/http-api-contract.ts";
import { BannerPublicHttpRoutes } from "./server/banner/public-http-routes.ts";
import { buildApiLiveLayerFromValues } from "./server/effect-app.ts";
import { AppHttpApiLayer } from "./server/http-api-handlers.ts";
import { testAuth } from "./test/integration/auth.ts";
import { testDatabaseUrl, testDb } from "./test/integration/database.ts";
import { integrationHandler } from "./test/integration/http-handler.ts";
import type { IntegrationHandler } from "./test/integration/http-handler.ts";
import { testSecureRandomLayer } from "./test/integration/secure-random.ts";

const decodeBannerSummary = Schema.decodeUnknownSync(BannerSummary);

const decodeBannerListResponse = Schema.decodeUnknownSync(BannerListResponse);

const readJson = async (response: Response) => {
  const value: unknown = await response.json();

  return value;
};

const apiLiveLayer = buildApiLiveLayerFromValues({
  databaseUrl: testDatabaseUrl,
  discordGuildId: "test-discord-server-id",
  firecrawl: {
    apiKey: Redacted.make("test-firecrawl-api-key"),
    monthlyRequestBudget: 900,
    perUserMonthlyRequestBudget: 100,
  },
});

const requestServices = Layer.merge(apiLiveLayer, testSecureRandomLayer);

const combinedLayer = Layer.mergeAll(
  AppHttpApiLayer,
  BannerPublicHttpRoutes
).pipe(
  HttpRouter.provideRequest(requestServices),
  Layer.provideMerge(requestServices),
  Layer.provideMerge(buildBetterAuthServiceLayer(testAuth)),
  Layer.provide(HttpServer.layerServices)
);

const withBannerRoutes = <A>(
  runWith: (app: IntegrationHandler) => Promise<A>
) =>
  Effect.gen(function* acquireBannerRoutes() {
    const app = yield* integrationHandler(combinedLayer);

    return yield* Effect.promise(async () => await runWith(app));
  });

const requestApp = async (
  app: IntegrationHandler,
  path: string,
  init?: RequestInit
) => await app.handler(new Request(`http://localhost:3000${path}`, init));

const createSignedInUser = async (
  name: string,
  options: {
    readonly role?: "admin" | "user";
    readonly verified?: boolean;
  } = {}
) => {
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

  expect(response.status).toBe(200);
  const cookie = response.headers.get("set-cookie");
  expect(cookie).toBeTruthy();

  await testDb
    .update(user)
    .set({
      role: options.role ?? "user",
      verified: options.verified ?? true,
    })
    .where(eq(user.email, email));

  return { cookie: cookie ?? "" };
};

const samplePngBytes = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x01, 0xf4, 0x00, 0x00, 0x00, 0x64, 0x08, 0x06,
  0x00, 0x00, 0x00,
]);

const samplePngBase64 = Buffer.from(samplePngBytes).toString("base64");

describe("profile banner routes integration", () => {
  effectIt.effect(
    "persists bytea images in PostgreSQL, serves them publicly without auth, and supports admin moderation",
    () =>
      withBannerRoutes(async (app) => {
        const alice = await createSignedInUser("alice-banner");
        const bob = await createSignedInUser("bob-banner");
        const admin = await createSignedInUser("admin-banner", {
          role: "admin",
        });

        const uploadResponse = await requestApp(app, "/profile-banners", {
          body: JSON.stringify({
            data: samplePngBase64,
            name: "Baner Alicji",
          }),
          headers: {
            "Content-Type": "application/json",
            cookie: alice.cookie,
          },
          method: "POST",
        });

        expect(uploadResponse.status).toBe(200);
        const created = decodeBannerSummary(await readJson(uploadResponse));
        expect(created.width).toBe(500);
        expect(created.height).toBe(100);

        const publicFetch = await requestApp(app, created.publicPath);
        expect(publicFetch.status).toBe(200);
        expect(publicFetch.headers.get("content-type")).toBe("image/png");
        expect(new Uint8Array(await publicFetch.arrayBuffer())).toEqual(
          samplePngBytes
        );

        const bobList = await requestApp(app, "/profile-banners", {
          headers: { cookie: bob.cookie },
        });
        expect(bobList.status).toBe(200);
        expect(decodeBannerListResponse(await readJson(bobList))).toEqual({
          items: [],
          limit: MAX_BANNERS_PER_USER,
          ownCount: 0,
        });

        const bobDelete = await requestApp(app, "/profile-banners/delete", {
          body: JSON.stringify({ id: created.id }),
          headers: {
            "Content-Type": "application/json",
            cookie: bob.cookie,
          },
          method: "POST",
        });
        expect(bobDelete.status).toBe(403);

        const adminAll = await requestApp(app, "/profile-banners/all", {
          headers: { cookie: admin.cookie },
        });
        expect(adminAll.status).toBe(200);
        const adminBody = decodeBannerListResponse(await readJson(adminAll));
        expect(adminBody.items.map((item) => item.id)).toEqual([created.id]);

        const adminDelete = await requestApp(app, "/profile-banners/delete", {
          body: JSON.stringify({ id: created.id }),
          headers: {
            "Content-Type": "application/json",
            cookie: admin.cookie,
          },
          method: "POST",
        });
        expect(adminDelete.status).toBe(200);

        const afterDelete = await requestApp(app, created.publicPath);
        expect(afterDelete.status).toBe(404);
      })
  );

  effectIt.effect(
    "enforces the 20-banner per-user limit atomically in PostgreSQL",
    () =>
      withBannerRoutes(async (app) => {
        const member = await createSignedInUser("quota-member");
        let firstBannerId = 0;

        for (let index = 1; index <= MAX_BANNERS_PER_USER; index += 1) {
          const response = await requestApp(app, "/profile-banners", {
            body: JSON.stringify({
              data: samplePngBase64,
              name: `Baner ${index}`,
            }),
            headers: {
              "Content-Type": "application/json",
              cookie: member.cookie,
            },
            method: "POST",
          });

          expect(response.status).toBe(200);

          if (index === 1) {
            const first = decodeBannerSummary(await readJson(response));
            firstBannerId = first.id;
          }
        }

        const overflow = await requestApp(app, "/profile-banners", {
          body: JSON.stringify({
            data: samplePngBase64,
            name: "Baner 21",
          }),
          headers: {
            "Content-Type": "application/json",
            cookie: member.cookie,
          },
          method: "POST",
        });
        expect(overflow.status).toBe(409);

        const deleteFirst = await requestApp(app, "/profile-banners/delete", {
          body: JSON.stringify({ id: firstBannerId }),
          headers: {
            "Content-Type": "application/json",
            cookie: member.cookie,
          },
          method: "POST",
        });
        expect(deleteFirst.status).toBe(200);

        const retryUpload = await requestApp(app, "/profile-banners", {
          body: JSON.stringify({
            data: samplePngBase64,
            name: "Baner po zwolnieniu miejsca",
          }),
          headers: {
            "Content-Type": "application/json",
            cookie: member.cookie,
          },
          method: "POST",
        });
        expect(retryUpload.status).toBe(200);
      })
  );
});

import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { HttpRouter, HttpServer } from "effect/http";
import { HttpApi, HttpApiBuilder } from "effect/http-api";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { describe, expect } from "vite-plus/test";

import {
  buildBannerPublicPath,
  MAX_BANNERS_PER_USER,
} from "../../domain/banner/banner-image.ts";
import { BannerId } from "../../domain/core-identifiers.ts";
import { AppUserId } from "../../domain/squad-builder/app-user-id.ts";
import { CurrentSession } from "../../protocol/auth/current-session.ts";
import type { RequestSession } from "../../protocol/auth/current-session.ts";
import { SessionMiddleware } from "../../protocol/auth/http-api-middleware.ts";
import {
  BannerHttpApiGroup,
  BannerListResponse,
  BannerSummary,
} from "../../protocol/banner/http-api-contract.ts";
import {
  ApplicationConflict,
  ApplicationDependencyUnavailable,
  ApplicationForbidden,
  ApplicationNotFound,
} from "../../services/application-errors.ts";
import { BannerStore } from "../../services/banner/banner-store.ts";
import type {
  BannerBinaryContent,
  BannerRecord,
} from "../../services/banner/banner-store.ts";
import { integrationHandler } from "../../test/integration/http-handler.ts";
import { testSecureRandomLayer } from "../../test/integration/secure-random.ts";
import { BannerHttpApiHandlers } from "./http-api-handlers.ts";
import { BannerPublicHttpRoutes } from "./public-http-routes.ts";

const memberId = AppUserId.make("banner-member");

const otherMemberId = AppUserId.make("banner-other-member");

const adminId = AppUserId.make("banner-admin");

const decodeBannerSummary = Schema.decodeUnknownSync(BannerSummary);

const decodeBannerListResponse = Schema.decodeUnknownSync(BannerListResponse);

const readJson = async (response: Response) => {
  const value: unknown = await response.json();

  return value;
};

const makeSession = (options: {
  readonly id: AppUserId;
  readonly name: string;
  readonly role: "admin" | "user";
  readonly verified: boolean;
}) =>
  ({
    session: {
      createdAt: new Date(0),
      expiresAt: new Date(1),
      id: `session-${options.id}`,
      token: "test-token",
      updatedAt: new Date(0),
      userId: options.id,
    },
    user: {
      createdAt: new Date(0),
      email: `${options.id}@example.com`,
      emailVerified: true,
      id: options.id,
      name: options.name,
      role: options.role,
      updatedAt: new Date(0),
      verified: options.verified,
    },
  }) satisfies RequestSession;

const verifiedMemberSession = makeSession({
  id: memberId,
  name: "Member",
  role: "user",
  verified: true,
});

const otherMemberSession = makeSession({
  id: otherMemberId,
  name: "Other Member",
  role: "user",
  verified: true,
});

const unverifiedSession = makeSession({
  id: AppUserId.make("unverified-user"),
  name: "Unverified",
  role: "user",
  verified: false,
});

const adminSession = makeSession({
  id: adminId,
  name: "Admin",
  role: "admin",
  verified: true,
});

const sampleGifBytes = new Uint8Array([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0xd4, 0x01, 0x3c, 0x00, 0x80, 0x00, 0x00,
  0xff, 0xff, 0xff, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00,
  0x01, 0x00, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00, 0x3b,
]);

const sampleGifBase64 = Buffer.from(sampleGifBytes).toString("base64");

interface StoredBanner {
  readonly content: BannerBinaryContent;
  readonly record: BannerRecord;
}

const makeInMemoryBannerStore = (initial: StoredBanner[] = []) => {
  const rows: StoredBanner[] = [...initial];
  let nextId = rows.length + 1;

  const store = BannerStore.of({
    create: (input) =>
      Effect.gen(function* createInMemory() {
        const ownCount = rows.filter(
          (row) => row.record.userId === input.userId
        ).length;

        if (ownCount >= input.maxBannersPerUser) {
          return yield* new ApplicationConflict({
            message: `Osiągnięto limit ${input.maxBannersPerUser} banerów.`,
          });
        }

        const id = BannerId.make(nextId);
        nextId += 1;

        const record: BannerRecord = {
          createdAt: input.createdAt,
          extension: input.extension,
          height: input.height,
          id,
          mimeType: input.mimeType,
          name: input.name,
          publicId: input.publicId,
          publicPath: buildBannerPublicPath(input.publicId, input.extension),
          sizeBytes: input.sizeBytes,
          user: {
            id: input.userId,
            image: null,
            name: input.userId,
          },
          userId: input.userId,
          width: input.width,
        };

        rows.unshift({
          content: {
            data: new Uint8Array(input.data),
            extension: input.extension,
            mimeType: input.mimeType,
            publicId: input.publicId,
            sizeBytes: input.sizeBytes,
          },
          record,
        });

        return record;
      }),
    delete: (input) =>
      Effect.gen(function* deleteInMemory() {
        const index = rows.findIndex((row) => row.record.id === input.id);

        if (index === -1) {
          return yield* new ApplicationNotFound({
            message: "Baner nie został znaleziony.",
          });
        }

        const existing = rows[index];

        if (
          existing !== undefined &&
          !input.actorIsAdmin &&
          existing.record.userId !== input.actorUserId
        ) {
          return yield* new ApplicationForbidden({
            message: "Nie masz uprawnień do usunięcia tego banera.",
          });
        }

        rows.splice(index, 1);
      }),
    findContent: ({ extension, publicId }) =>
      Effect.sync(() => {
        const match = rows.find(
          (row) =>
            row.content.publicId === publicId &&
            row.content.extension === extension
        );

        return match?.content ?? null;
      }),
    listAll: ({ actorUserId }) =>
      Effect.sync(() => ({
        items: rows.map((row) => row.record),
        limit: MAX_BANNERS_PER_USER,
        ownCount: rows.filter((row) => row.record.userId === actorUserId)
          .length,
      })),
    listOwn: ({ userId }) =>
      Effect.sync(() => {
        const items: BannerRecord[] = [];

        for (const row of rows) {
          if (row.record.userId === userId) {
            items.push(row.record);
          }
        }

        return {
          items,
          limit: MAX_BANNERS_PER_USER,
          ownCount: items.length,
        };
      }),
  });

  return Layer.succeed(BannerStore, store);
};

const bannerApi = HttpApi.make("tepirekApi")
  .add(BannerHttpApiGroup)
  .middleware(SessionMiddleware);

const makeAppLayer = (
  currentSession: RequestSession | null,
  storeLayer: Layer.Layer<BannerStore>
) => {
  const apiLayer = HttpApiBuilder.layer(bannerApi).pipe(
    Layer.provide(
      BannerHttpApiHandlers.pipe(
        Layer.provideMerge(
          Layer.succeed(
            SessionMiddleware,
            SessionMiddleware.of((effect) =>
              Effect.provideService(effect, CurrentSession, currentSession)
            )
          )
        )
      )
    )
  );

  const requestServices = Layer.merge(storeLayer, testSecureRandomLayer);

  return Layer.mergeAll(apiLayer, BannerPublicHttpRoutes).pipe(
    HttpRouter.provideRequest(requestServices),
    Layer.provide(requestServices),
    Layer.provide(HttpServer.layerServices)
  );
};

describe("BannerHttpApiHandlers and BannerPublicHttpRoutes", () => {
  it.effect(
    "uploads a verified member banner, serves it publicly with ETag/CORP headers, and supports deletion",
    () =>
      Effect.gen(function* uploadAndServeTest() {
        const storeLayer = makeInMemoryBannerStore();
        const app = yield* integrationHandler(
          makeAppLayer(verifiedMemberSession, storeLayer)
        );

        const uploadResponse = yield* Effect.promise(
          async () =>
            await app.handler(
              new Request("http://localhost:3000/profile-banners", {
                body: JSON.stringify({
                  data: sampleGifBase64,
                  name: "  Baner Gildii  ",
                }),
                headers: { "Content-Type": "application/json" },
                method: "POST",
              })
            )
        );

        expect(uploadResponse.status).toBe(200);
        const created = decodeBannerSummary(
          yield* Effect.promise(async () => await readJson(uploadResponse))
        );

        expect(created.name).toBe("Baner Gildii");
        expect(created.mimeType).toBe("image/gif");
        expect(created.extension).toBe("gif");
        expect(created.width).toBe(468);
        expect(created.height).toBe(60);
        expect(created.publicPath).toBe(`/banners/${created.publicId}.gif`);

        const publicResponse = yield* Effect.promise(
          async () =>
            await app.handler(
              new Request(`http://localhost:3000${created.publicPath}`)
            )
        );

        expect(publicResponse.status).toBe(200);
        expect(publicResponse.headers.get("content-type")).toBe("image/gif");
        expect(publicResponse.headers.get("cache-control")).toBe(
          "public, max-age=31536000, immutable"
        );
        expect(publicResponse.headers.get("cross-origin-resource-policy")).toBe(
          "cross-origin"
        );
        expect(publicResponse.headers.get("x-content-type-options")).toBe(
          "nosniff"
        );
        const etag = publicResponse.headers.get("etag");
        expect(etag).toBe(`"${created.publicId}"`);

        const returnedBytes = new Uint8Array(
          yield* Effect.promise(async () => await publicResponse.arrayBuffer())
        );
        expect(returnedBytes).toEqual(sampleGifBytes);

        const notModified = yield* Effect.promise(
          async () =>
            await app.handler(
              new Request(`http://localhost:3000${created.publicPath}`, {
                headers: { "If-None-Match": etag ?? "" },
              })
            )
        );
        expect(notModified.status).toBe(304);

        const wrongExtension = yield* Effect.promise(
          async () =>
            await app.handler(
              new Request(
                `http://localhost:3000/banners/${created.publicId}.png`
              )
            )
        );
        expect(wrongExtension.status).toBe(404);

        const deleteResponse = yield* Effect.promise(
          async () =>
            await app.handler(
              new Request("http://localhost:3000/profile-banners/delete", {
                body: JSON.stringify({ id: created.id }),
                headers: { "Content-Type": "application/json" },
                method: "POST",
              })
            )
        );
        expect(deleteResponse.status).toBe(200);

        const afterDelete = yield* Effect.promise(
          async () =>
            await app.handler(
              new Request(`http://localhost:3000${created.publicPath}`)
            )
        );
        expect(afterDelete.status).toBe(404);
      })
  );

  it.effect(
    "enforces auth, verification, ownership, and admin moderation policies",
    () =>
      Effect.gen(function* authAndModerationTest() {
        const storeLayer = makeInMemoryBannerStore();

        const anonymousApp = yield* integrationHandler(
          makeAppLayer(null, storeLayer)
        );
        const unverifiedApp = yield* integrationHandler(
          makeAppLayer(unverifiedSession, storeLayer)
        );
        const ownerApp = yield* integrationHandler(
          makeAppLayer(verifiedMemberSession, storeLayer)
        );
        const otherMemberApp = yield* integrationHandler(
          makeAppLayer(otherMemberSession, storeLayer)
        );
        const adminApp = yield* integrationHandler(
          makeAppLayer(adminSession, storeLayer)
        );

        const anonymousList = yield* Effect.promise(
          async () =>
            await anonymousApp.handler(
              new Request("http://localhost:3000/profile-banners")
            )
        );
        expect(anonymousList.status).toBe(401);

        const unverifiedList = yield* Effect.promise(
          async () =>
            await unverifiedApp.handler(
              new Request("http://localhost:3000/profile-banners")
            )
        );
        expect(unverifiedList.status).toBe(403);

        const memberAll = yield* Effect.promise(
          async () =>
            await ownerApp.handler(
              new Request("http://localhost:3000/profile-banners/all")
            )
        );
        expect(memberAll.status).toBe(403);

        const uploadResponse = yield* Effect.promise(
          async () =>
            await ownerApp.handler(
              new Request("http://localhost:3000/profile-banners", {
                body: JSON.stringify({
                  data: sampleGifBase64,
                  name: "Baner właściciela",
                }),
                headers: { "Content-Type": "application/json" },
                method: "POST",
              })
            )
        );
        const uploaded = decodeBannerSummary(
          yield* Effect.promise(async () => await readJson(uploadResponse))
        );

        const otherDelete = yield* Effect.promise(
          async () =>
            await otherMemberApp.handler(
              new Request("http://localhost:3000/profile-banners/delete", {
                body: JSON.stringify({ id: uploaded.id }),
                headers: { "Content-Type": "application/json" },
                method: "POST",
              })
            )
        );
        expect(otherDelete.status).toBe(403);

        const adminListAll = yield* Effect.promise(
          async () =>
            await adminApp.handler(
              new Request("http://localhost:3000/profile-banners/all")
            )
        );
        expect(adminListAll.status).toBe(200);
        const allBody = decodeBannerListResponse(
          yield* Effect.promise(async () => await readJson(adminListAll))
        );
        expect(allBody.items).toHaveLength(1);
        expect(allBody.items[0]?.id).toBe(uploaded.id);

        const adminDelete = yield* Effect.promise(
          async () =>
            await adminApp.handler(
              new Request("http://localhost:3000/profile-banners/delete", {
                body: JSON.stringify({ id: uploaded.id }),
                headers: { "Content-Type": "application/json" },
                method: "POST",
              })
            )
        );
        expect(adminDelete.status).toBe(200);
      })
  );

  it.effect(
    "rejects non-image payloads with 400 and returns 503 when public banner storage is unavailable",
    () =>
      Effect.gen(function* validationAndUnavailableTest() {
        const storeLayer = makeInMemoryBannerStore();
        const app = yield* integrationHandler(
          makeAppLayer(verifiedMemberSession, storeLayer)
        );

        const invalidResponse = yield* Effect.promise(
          async () =>
            await app.handler(
              new Request("http://localhost:3000/profile-banners", {
                body: JSON.stringify({
                  data: Buffer.from("<svg></svg>").toString("base64"),
                  name: "Fake SVG",
                }),
                headers: { "Content-Type": "application/json" },
                method: "POST",
              })
            )
        );
        expect(invalidResponse.status).toBe(400);

        const unavailableStore = Layer.succeed(
          BannerStore,
          BannerStore.of({
            create: () =>
              Effect.fail(
                new ApplicationDependencyUnavailable({
                  cause: new Error("db down"),
                  operation: "createBanner",
                })
              ),
            delete: () =>
              Effect.fail(
                new ApplicationDependencyUnavailable({
                  cause: new Error("db down"),
                  operation: "deleteBanner",
                })
              ),
            findContent: () =>
              Effect.fail(
                new ApplicationDependencyUnavailable({
                  cause: new Error("db down"),
                  operation: "findBannerContent",
                })
              ),
            listAll: () =>
              Effect.fail(
                new ApplicationDependencyUnavailable({
                  cause: new Error("db down"),
                  operation: "listAllBanners",
                })
              ),
            listOwn: () =>
              Effect.fail(
                new ApplicationDependencyUnavailable({
                  cause: new Error("db down"),
                  operation: "listOwnBanners",
                })
              ),
          })
        );

        const unavailableApp = yield* integrationHandler(
          makeAppLayer(null, unavailableStore)
        );
        const publicUnavailable = yield* Effect.promise(
          async () =>
            await unavailableApp.handler(
              new Request(
                "http://localhost:3000/banners/0123456789abcdef00112233.png"
              )
            )
        );
        expect(publicUnavailable.status).toBe(503);
      })
  );
});

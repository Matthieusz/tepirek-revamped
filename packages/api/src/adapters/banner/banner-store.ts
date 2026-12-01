/* eslint-disable no-shadow -- Named Effect generators mirror service names for traces. */
import type { EffectPgDatabase } from "@tepirek-revamped/db/effect";
import { EffectDatabase } from "@tepirek-revamped/db/effect";
import { user } from "@tepirek-revamped/db/schema/auth";
import { profileBanner } from "@tepirek-revamped/db/schema/banner";
import { and, count, desc, eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Schema from "effect/Schema";

import {
  BannerExtension,
  BannerMimeType,
  BannerPublicId,
  buildBannerPublicPath,
  MAX_BANNERS_PER_USER,
} from "../../domain/banner/banner-image.ts";
import { BannerId } from "../../domain/core-identifiers.ts";
import { AppUserId } from "../../domain/squad-builder/app-user-id.ts";
import {
  ApplicationConflict,
  ApplicationDependencyUnavailable,
  ApplicationForbidden,
  ApplicationNotFound,
} from "../../services/application-errors.ts";
import { BannerStore } from "../../services/banner/banner-store.ts";
import type {
  BannerRecord,
  CreateBannerInput,
  DeleteBannerInput,
  FindBannerContentInput,
  ListAllBannersInput,
  ListOwnBannersInput,
} from "../../services/banner/banner-store.ts";
import {
  buildDirectPersistenceQuery,
  decodePersistedValue,
} from "../persistence-query.ts";

const persistenceQuery = buildDirectPersistenceQuery(
  (input) => new ApplicationDependencyUnavailable(input)
);

const decodePersisted = <A>(
  schema: Schema.ConstraintDecoder<A>,
  operation: string
) =>
  decodePersistedValue(
    schema,
    operation,
    // oxlint-disable-next-line promise/prefer-await-to-callbacks -- Effect combinators use callbacks for typed error mapping.
    (error) => new ApplicationDependencyUnavailable(error)
  );

interface SelectedBannerMetadataRow {
  readonly createdAt: Date;
  readonly extension: string;
  readonly height: number | null;
  readonly id: number;
  readonly mimeType: string;
  readonly name: string;
  readonly publicId: string;
  readonly sizeBytes: number;
  readonly user: {
    readonly id: string;
    readonly image: string | null;
    readonly name: string | null;
  } | null;
  readonly userId: string;
  readonly width: number | null;
}

const bannerMetadataSelection = {
  createdAt: profileBanner.createdAt,
  extension: profileBanner.extension,
  height: profileBanner.height,
  id: profileBanner.id,
  mimeType: profileBanner.mimeType,
  name: profileBanner.name,
  publicId: profileBanner.publicId,
  sizeBytes: profileBanner.sizeBytes,
  user: {
    id: user.id,
    image: user.image,
    name: user.name,
  },
  userId: profileBanner.userId,
  width: profileBanner.width,
} as const;

const decodeBannerRow = (row: SelectedBannerMetadataRow, operation: string) =>
  Effect.gen(function* decodeBannerMetadata() {
    const id = yield* decodePersisted(BannerId, operation)(row.id);
    const userId = yield* decodePersisted(AppUserId, operation)(row.userId);
    const publicId = yield* decodePersisted(
      BannerPublicId,
      operation
    )(row.publicId);
    const extension = yield* decodePersisted(
      BannerExtension,
      operation
    )(row.extension);
    const mimeType = yield* decodePersisted(
      BannerMimeType,
      operation
    )(row.mimeType);

    const author =
      row.user === null
        ? null
        : {
            ...row.user,
            id: yield* decodePersisted(AppUserId, operation)(row.user.id),
          };

    return {
      createdAt: row.createdAt,
      extension,
      height: row.height,
      id,
      mimeType,
      name: row.name,
      publicId,
      publicPath: buildBannerPublicPath(publicId, extension),
      sizeBytes: row.sizeBytes,
      user: author,
      userId,
      width: row.width,
    } satisfies BannerRecord;
  });

const createWithDatabase = (database: EffectPgDatabase) =>
  Effect.fnUntraced(function* createBannerWithDatabase(
    input: CreateBannerInput
  ) {
    const createdRow = yield* persistenceQuery(
      "createBanner",
      database.transaction((tx) =>
        Effect.gen(function* createBannerTransaction() {
          yield* tx.execute(
            sql`select pg_advisory_xact_lock(hashtext(${input.userId}))`
          );

          const [countRow] = yield* tx
            .select({ total: count() })
            .from(profileBanner)
            .where(eq(profileBanner.userId, input.userId));

          if ((countRow?.total ?? 0) >= input.maxBannersPerUser) {
            return yield* new ApplicationConflict({
              message: `Osiągnięto limit ${input.maxBannersPerUser} banerów. Usuń istniejący baner, aby wgrać nowy.`,
            });
          }

          const [inserted] = yield* tx
            .insert(profileBanner)
            .values({
              createdAt: input.createdAt,
              data: Buffer.from(
                input.data.buffer,
                input.data.byteOffset,
                input.data.byteLength
              ),
              extension: input.extension,
              height: input.height,
              mimeType: input.mimeType,
              name: input.name,
              publicId: input.publicId,
              sizeBytes: input.sizeBytes,
              userId: input.userId,
              width: input.width,
            })
            .returning({ id: profileBanner.id });

          if (inserted === undefined) {
            return yield* new ApplicationDependencyUnavailable({
              cause: new Error("Banner insert returned no row"),
              operation: "createBanner",
            });
          }

          const [joined] = yield* tx
            .select(bannerMetadataSelection)
            .from(profileBanner)
            .leftJoin(user, eq(profileBanner.userId, user.id))
            .where(eq(profileBanner.id, inserted.id))
            .limit(1);

          if (joined === undefined) {
            return yield* new ApplicationDependencyUnavailable({
              cause: new Error("Inserted banner could not be reloaded"),
              operation: "createBanner",
            });
          }

          return joined;
        })
      )
    );

    return yield* decodeBannerRow(createdRow, "createBanner.decode");
  });

const deleteWithDatabase = (database: EffectPgDatabase) =>
  Effect.fnUntraced(function* deleteBannerWithDatabase(
    input: DeleteBannerInput
  ) {
    const [existing] = yield* persistenceQuery(
      "findBannerForDelete",
      database
        .select({ id: profileBanner.id, userId: profileBanner.userId })
        .from(profileBanner)
        .where(eq(profileBanner.id, input.id))
        .limit(1)
    );

    if (existing === undefined) {
      return yield* new ApplicationNotFound({
        message: "Baner nie został znaleziony.",
      });
    }

    if (!input.actorIsAdmin && existing.userId !== input.actorUserId) {
      return yield* new ApplicationForbidden({
        message: "Nie masz uprawnień do usunięcia tego banera.",
      });
    }

    yield* persistenceQuery(
      "deleteBanner",
      database.delete(profileBanner).where(eq(profileBanner.id, input.id))
    );
  });

const listOwnWithDatabase = (database: EffectPgDatabase) =>
  Effect.fnUntraced(function* listOwnBannersWithDatabase(
    input: ListOwnBannersInput
  ) {
    const rows = yield* persistenceQuery(
      "listOwnBanners",
      database
        .select(bannerMetadataSelection)
        .from(profileBanner)
        .leftJoin(user, eq(profileBanner.userId, user.id))
        .where(eq(profileBanner.userId, input.userId))
        .orderBy(desc(profileBanner.createdAt), desc(profileBanner.id))
    );

    const items = yield* Effect.forEach(rows, (row) =>
      decodeBannerRow(row, "listOwnBanners.decode")
    );

    return {
      items,
      limit: MAX_BANNERS_PER_USER,
      ownCount: items.length,
    };
  });

const listAllWithDatabase = (database: EffectPgDatabase) =>
  Effect.fnUntraced(function* listAllBannersWithDatabase(
    input: ListAllBannersInput
  ) {
    const rows = yield* persistenceQuery(
      "listAllBanners",
      database
        .select(bannerMetadataSelection)
        .from(profileBanner)
        .leftJoin(user, eq(profileBanner.userId, user.id))
        .orderBy(desc(profileBanner.createdAt), desc(profileBanner.id))
    );

    const items = yield* Effect.forEach(rows, (row) =>
      decodeBannerRow(row, "listAllBanners.decode")
    );

    const ownCount = items.filter(
      (item) => item.userId === input.actorUserId
    ).length;

    return {
      items,
      limit: MAX_BANNERS_PER_USER,
      ownCount,
    };
  });

const findContentWithDatabase = (database: EffectPgDatabase) =>
  Effect.fnUntraced(function* findBannerContentWithDatabase(
    input: FindBannerContentInput
  ) {
    const [row] = yield* persistenceQuery(
      "findBannerContent",
      database
        .select({
          data: profileBanner.data,
          extension: profileBanner.extension,
          mimeType: profileBanner.mimeType,
          publicId: profileBanner.publicId,
          sizeBytes: profileBanner.sizeBytes,
        })
        .from(profileBanner)
        .where(
          and(
            eq(profileBanner.publicId, input.publicId),
            eq(profileBanner.extension, input.extension)
          )
        )
        .limit(1)
    );

    if (row === undefined) {
      return null;
    }

    const publicId = yield* decodePersisted(
      BannerPublicId,
      "findBannerContent.decode"
    )(row.publicId);
    const extension = yield* decodePersisted(
      BannerExtension,
      "findBannerContent.decode"
    )(row.extension);
    const mimeType = yield* decodePersisted(
      BannerMimeType,
      "findBannerContent.decode"
    )(row.mimeType);

    return {
      data: new Uint8Array(
        row.data.buffer,
        row.data.byteOffset,
        row.data.byteLength
      ),
      extension,
      mimeType,
      publicId,
      sizeBytes: row.sizeBytes,
    };
  });

const getDatabaseSync = EffectDatabase.useSync.bind(EffectDatabase);

export const BannerStoreLayer: Layer.Layer<BannerStore, never, EffectDatabase> =
  Layer.effect(
    BannerStore,
    getDatabaseSync((database) =>
      BannerStore.of({
        create: Effect.fn("BannerStore.create")(createWithDatabase(database)),
        delete: Effect.fn("BannerStore.delete")(deleteWithDatabase(database)),
        findContent: Effect.fn("BannerStore.findContent")(
          findContentWithDatabase(database)
        ),
        listAll: Effect.fn("BannerStore.listAll")(
          listAllWithDatabase(database)
        ),
        listOwn: Effect.fn("BannerStore.listOwn")(
          listOwnWithDatabase(database)
        ),
      })
    )
  );

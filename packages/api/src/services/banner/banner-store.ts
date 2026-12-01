import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";

import type {
  BannerExtension,
  BannerMimeType,
  BannerPublicId,
} from "../../domain/banner/banner-image.ts";
import type { BannerId } from "../../domain/core-identifiers.ts";
import type { AppUserId } from "../../domain/squad-builder/app-user-id.ts";
import type {
  ApplicationConflict,
  ApplicationDependencyUnavailable,
  ApplicationForbidden,
  ApplicationNotFound,
} from "../application-errors.ts";

interface BannerAuthor {
  readonly id: AppUserId;
  readonly image: string | null;
  readonly name: string | null;
}

export interface BannerRecord {
  readonly createdAt: Date;
  readonly extension: BannerExtension;
  readonly height: number | null;
  readonly id: BannerId;
  readonly mimeType: BannerMimeType;
  readonly name: string;
  readonly publicId: BannerPublicId;
  readonly publicPath: string;
  readonly sizeBytes: number;
  readonly user: BannerAuthor | null;
  readonly userId: AppUserId;
  readonly width: number | null;
}

export interface BannerListPage {
  readonly items: readonly BannerRecord[];
  readonly limit: number;
  readonly ownCount: number;
}

export interface BannerBinaryContent {
  readonly data: Uint8Array;
  readonly extension: BannerExtension;
  readonly mimeType: BannerMimeType;
  readonly publicId: BannerPublicId;
  readonly sizeBytes: number;
}

export interface CreateBannerInput {
  readonly createdAt: Date;
  readonly data: Uint8Array;
  readonly extension: BannerExtension;
  readonly height: number | null;
  readonly maxBannersPerUser: number;
  readonly mimeType: BannerMimeType;
  readonly name: string;
  readonly publicId: BannerPublicId;
  readonly sizeBytes: number;
  readonly userId: AppUserId;
  readonly width: number | null;
}

export interface DeleteBannerInput {
  readonly actorIsAdmin: boolean;
  readonly actorUserId: AppUserId;
  readonly id: BannerId;
}

export interface ListOwnBannersInput {
  readonly userId: AppUserId;
}

export interface ListAllBannersInput {
  readonly actorUserId: AppUserId;
}

export interface FindBannerContentInput {
  readonly extension: BannerExtension;
  readonly publicId: BannerPublicId;
}

/** Persistence and binary storage port for Margonem profile banners. */
export class BannerStore extends Context.Service<
  BannerStore,
  {
    readonly create: (
      input: CreateBannerInput
    ) => Effect.Effect<
      BannerRecord,
      ApplicationConflict | ApplicationDependencyUnavailable
    >;
    readonly delete: (
      input: DeleteBannerInput
    ) => Effect.Effect<
      void,
      | ApplicationDependencyUnavailable
      | ApplicationForbidden
      | ApplicationNotFound
    >;
    readonly findContent: (
      input: FindBannerContentInput
    ) => Effect.Effect<
      BannerBinaryContent | null,
      ApplicationDependencyUnavailable
    >;
    readonly listAll: (
      input: ListAllBannersInput
    ) => Effect.Effect<BannerListPage, ApplicationDependencyUnavailable>;
    readonly listOwn: (
      input: ListOwnBannersInput
    ) => Effect.Effect<BannerListPage, ApplicationDependencyUnavailable>;
  }
>()("@tepirek-revamped/api/BannerStore") {}

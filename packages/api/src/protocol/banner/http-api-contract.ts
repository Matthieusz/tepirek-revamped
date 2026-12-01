/* eslint-disable import/namespace, typescript/no-empty-interface, typescript/no-empty-object-type -- Schema record interfaces intentionally merge runtime schemas with their inferred types. */
/* eslint-disable max-classes-per-file -- Contract-only tagged error schemas are collocated with endpoint definitions. */
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import * as Schema from "effect/Schema";

import {
  BannerExtension,
  BannerMimeType,
  BannerPublicId,
} from "../../domain/banner/banner-image.ts";
import { BannerId } from "../../domain/core-identifiers.ts";
import { AppUserId } from "../../domain/squad-builder/app-user-id.ts";

export {
  ALLOWED_BANNER_EXTENSIONS,
  ALLOWED_BANNER_MIME_TYPES,
  BannerExtension,
  BannerMimeType,
  BannerPublicId,
  buildBannerPublicPath,
  MAX_BANNER_NAME_LENGTH,
  MAX_BANNER_SIZE_BYTES,
  MAX_BANNERS_PER_USER,
} from "../../domain/banner/banner-image.ts";
export { BannerId } from "../../domain/core-identifiers.ts";

const { NonEmptyString } = Schema;

export const UploadBannerPayload = Schema.Struct({
  data: Schema.Uint8ArrayFromBase64,
  name: NonEmptyString,
});

export interface UploadBannerPayload extends Schema.Schema.Type<
  typeof UploadBannerPayload
> {}

export const DeleteBannerPayload = Schema.Struct({
  id: BannerId,
});

export interface DeleteBannerPayload extends Schema.Schema.Type<
  typeof DeleteBannerPayload
> {}

export const BannerAuthor = Schema.Struct({
  id: AppUserId,
  image: Schema.NullOr(Schema.String),
  name: Schema.NullOr(Schema.String),
});

export interface BannerAuthor extends Schema.Schema.Type<typeof BannerAuthor> {}

export const BannerSummary = Schema.Struct({
  createdAt: Schema.DateFromString,
  extension: BannerExtension,
  height: Schema.NullOr(Schema.Int),
  id: BannerId,
  mimeType: BannerMimeType,
  name: NonEmptyString,
  publicId: BannerPublicId,
  publicPath: NonEmptyString,
  sizeBytes: Schema.Int,
  user: Schema.NullOr(BannerAuthor),
  userId: AppUserId,
  width: Schema.NullOr(Schema.Int),
});

export interface BannerSummary extends Schema.Schema.Type<
  typeof BannerSummary
> {}

export const BannerListResponse = Schema.Struct({
  items: Schema.Array(BannerSummary),
  limit: Schema.Int,
  ownCount: Schema.Int,
});

export interface BannerListResponse extends Schema.Schema.Type<
  typeof BannerListResponse
> {}

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a curried class factory, not an error constructor.
export class BannerBadRequest extends Schema.TaggedError<
  BannerBadRequest,
  { readonly brand: unique symbol }
>()("BannerBadRequest", { message: Schema.String }, { httpApiStatus: 400 }) {}

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a curried class factory, not an error constructor.
export class BannerUnauthorized extends Schema.TaggedError<
  BannerUnauthorized,
  { readonly brand: unique symbol }
>()("BannerUnauthorized", { message: Schema.String }, { httpApiStatus: 401 }) {}

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a curried class factory, not an error constructor.
export class BannerForbidden extends Schema.TaggedError<
  BannerForbidden,
  { readonly brand: unique symbol }
>()("BannerForbidden", { message: Schema.String }, { httpApiStatus: 403 }) {}

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a curried class factory, not an error constructor.
export class BannerNotFound extends Schema.TaggedError<
  BannerNotFound,
  { readonly brand: unique symbol }
>()("BannerNotFound", { message: Schema.String }, { httpApiStatus: 404 }) {}

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a curried class factory, not an error constructor.
export class BannerConflict extends Schema.TaggedError<
  BannerConflict,
  { readonly brand: unique symbol }
>()("BannerConflict", { message: Schema.String }, { httpApiStatus: 409 }) {}

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a curried class factory, not an error constructor.
export class BannerPersistenceUnavailable extends Schema.TaggedError<
  BannerPersistenceUnavailable,
  { readonly brand: unique symbol }
>()(
  "BannerPersistenceUnavailable",
  { operation: Schema.String },
  { httpApiStatus: 500 }
) {}

export const BannerError = Schema.Union([
  BannerBadRequest,
  BannerUnauthorized,
  BannerForbidden,
  BannerNotFound,
  BannerConflict,
  BannerPersistenceUnavailable,
]);

export const BannerHttpApiGroup = HttpApiGroup.make("banner")
  .add(
    HttpApiEndpoint.get("listOwnBanners", "/", {
      error: BannerError.members,
      success: BannerListResponse,
    }),
    HttpApiEndpoint.get("listAllBanners", "/all", {
      error: BannerError.members,
      success: BannerListResponse,
    }),
    HttpApiEndpoint.post("uploadBanner", "/", {
      error: BannerError.members,
      payload: UploadBannerPayload,
      success: BannerSummary,
    }),
    HttpApiEndpoint.post("deleteBanner", "/delete", {
      error: BannerError.members,
      payload: DeleteBannerPayload,
      success: Schema.Void,
    })
  )
  .prefix("/profile-banners");

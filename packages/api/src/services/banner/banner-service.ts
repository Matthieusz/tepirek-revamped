import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import {
  BANNER_PUBLIC_ID_BYTE_LENGTH,
  BannerImageInspection,
  bytesToBannerPublicId,
  inspectBannerImage,
  MAX_BANNER_NAME_LENGTH,
  MAX_BANNERS_PER_USER,
  normalizeBannerName,
  parseBannerFileName,
} from "../../domain/banner/banner-image.ts";
import type { BannerId } from "../../domain/core-identifiers.ts";
import type { AppUserId } from "../../domain/squad-builder/app-user-id.ts";
import { ApplicationInvalidInput } from "../application-errors.ts";
import { BannerStore } from "./banner-store.ts";

/** Validates an image payload, generates a public ID, and persists a user's profile banner. */
export const uploadBanner = Effect.fn("Banner.upload")(
  function* uploadBanner(input: {
    readonly data: Uint8Array;
    readonly name: string;
    readonly userId: AppUserId;
  }) {
    const normalizedName = normalizeBannerName(input.name);

    if (normalizedName === null) {
      return yield* new ApplicationInvalidInput({
        message: `Nazwa banera musi mieć od 1 do ${MAX_BANNER_NAME_LENGTH} znaków.`,
      });
    }

    const validImage = yield* BannerImageInspection.$match(
      inspectBannerImage(input.data),
      {
        Empty: () =>
          Effect.fail(
            new ApplicationInvalidInput({
              message: "Plik jest pusty.",
            })
          ),
        TooLarge: () =>
          Effect.fail(
            new ApplicationInvalidInput({
              message: "Maksymalny rozmiar pliku to 5 MB.",
            })
          ),
        UnsupportedFormat: () =>
          Effect.fail(
            new ApplicationInvalidInput({
              message:
                "Obsługiwane formaty obrazów to PNG, JPG, WebP oraz GIF.",
            })
          ),
        Valid: (image) => Effect.succeed(image),
      }
    );

    const random = yield* SecureRandom.SecureRandom;
    const publicId = bytesToBannerPublicId(
      yield* random.randomBytes(BANNER_PUBLIC_ID_BYTE_LENGTH)
    );
    const createdAt = yield* DateTime.nowAsDate;
    const store = yield* BannerStore;

    return yield* store.create({
      createdAt,
      data: input.data,
      extension: validImage.extension,
      height: validImage.height,
      maxBannersPerUser: MAX_BANNERS_PER_USER,
      mimeType: validImage.mimeType,
      name: normalizedName,
      publicId,
      sizeBytes: validImage.sizeBytes,
      userId: input.userId,
      width: validImage.width,
    });
  }
);

/** Lists banners uploaded by the current verified user. */
export const listOwnBanners = Effect.fn("Banner.listOwn")(
  function* listOwnBanners(input: { readonly userId: AppUserId }) {
    const store = yield* BannerStore;

    return yield* store.listOwn({ userId: input.userId });
  }
);

/** Lists all guild banners for administrator moderation. */
export const listAllBanners = Effect.fn("Banner.listAll")(
  function* listAllBanners(input: { readonly actorUserId: AppUserId }) {
    const store = yield* BannerStore;

    return yield* store.listAll({ actorUserId: input.actorUserId });
  }
);

/** Deletes a banner owned by the actor, or any banner when invoked by an administrator. */
export const deleteBanner = Effect.fn("Banner.delete")(
  function* deleteBanner(input: {
    readonly actorIsAdmin: boolean;
    readonly actorUserId: AppUserId;
    readonly id: BannerId;
  }) {
    const store = yield* BannerStore;

    yield* store.delete(input);
  }
);

/** Resolves a public `<publicId>.<ext>` filename to its persisted image bytes and MIME type. */
export const getPublicBannerContent = Effect.fn("Banner.getPublicContent")(
  function* getPublicBannerContent(fileName: string) {
    const parsed = parseBannerFileName(fileName);

    if (parsed === null) {
      return null;
    }

    const store = yield* BannerStore;

    return yield* store.findContent(parsed);
  }
);

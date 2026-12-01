import type {
  BannerListResponse,
  BannerSummary,
  UploadBannerPayload,
} from "@tepirek-revamped/api/protocol/banner/http-api-contract";
import { Effect } from "effect";

import { asBannerId } from "@/lib/branded-ids";
import { AppHttpApiClient } from "@/lib/http-api-client-runtime";

/** Input for deleting a profile banner. */
export interface BannerIdInput {
  readonly id: number;
}

/** Input for uploading a profile banner. */
export type UploadBannerInput = UploadBannerPayload;

/** Effect that lists the current user's uploaded profile banners. */
export const listOwnBanners = Effect.fn("Web.Banner.listOwn")(
  function* listOwnBannersEffect() {
    const client = yield* AppHttpApiClient;

    return yield* client.banner.listOwnBanners({});
  }
);

/** Effect that lists all guild profile banners for administrators. */
export const listAllBanners = Effect.fn("Web.Banner.listAll")(
  function* listAllBannersEffect() {
    const client = yield* AppHttpApiClient;

    return yield* client.banner.listAllBanners({});
  }
);

/** Effect that uploads a new profile banner for the current user. */
export const uploadBanner = Effect.fn("Web.Banner.upload")(
  function* uploadBannerEffect(payload: UploadBannerInput) {
    const client = yield* AppHttpApiClient;

    return yield* client.banner.uploadBanner({ payload });
  }
);

/** Effect that deletes a profile banner after decoding its browser-provided ID. */
export const deleteBanner = Effect.fn("Web.Banner.delete")(
  function* deleteBannerEffect(input: BannerIdInput) {
    const client = yield* AppHttpApiClient;
    const id = yield* asBannerId(input.id);

    return yield* client.banner.deleteBanner({ payload: { id } });
  }
);

export type Banner = BannerSummary;

export type BannerList = BannerListResponse;

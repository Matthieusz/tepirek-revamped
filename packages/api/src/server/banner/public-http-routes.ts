import * as Effect from "effect/Effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { getPublicBannerContent } from "../../services/banner/banner-service.ts";

const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

const matchesIfNoneMatch = (headerValue: string | undefined, etag: string) => {
  if (headerValue === undefined || headerValue.trim().length === 0) {
    return false;
  }

  if (headerValue.trim() === "*") {
    return true;
  }

  return headerValue
    .split(",")
    .map((candidate) => candidate.trim())
    .some((candidate) => candidate === etag || candidate === `W/${etag}`);
};

const notFoundResponse = () =>
  HttpServerResponse.text("Not Found", {
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
    status: 404,
  });

/**
 * Public, unauthenticated image serving route for Margonem profile banners.
 * Serves verified image bytes with immutable caching and cross-origin embedding headers.
 */
export const BannerPublicHttpRoutes = HttpRouter.add(
  "GET",
  "/banners/:fileName",
  Effect.gen(function* servePublicBanner() {
    const params = yield* HttpRouter.params;
    const fileName = params.fileName;

    if (fileName === undefined) {
      return notFoundResponse();
    }

    const banner = yield* getPublicBannerContent(fileName).pipe(
      Effect.catchTag("ApplicationDependencyUnavailable", () =>
        Effect.succeed("unavailable" as const)
      )
    );

    if (banner === "unavailable") {
      return HttpServerResponse.text("Service Unavailable", {
        headers: {
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
        status: 503,
      });
    }

    if (banner === null) {
      return notFoundResponse();
    }

    const etag = `"${banner.publicId}"`;
    const request = yield* HttpServerRequest.HttpServerRequest;

    if (matchesIfNoneMatch(request.headers["if-none-match"], etag)) {
      return HttpServerResponse.empty({
        headers: {
          "cache-control": IMMUTABLE_CACHE_CONTROL,
          "cross-origin-resource-policy": "cross-origin",
          etag,
          "x-content-type-options": "nosniff",
        },
        status: 304,
      });
    }

    return HttpServerResponse.uint8Array(banner.data, {
      contentType: banner.mimeType,
      headers: {
        "cache-control": IMMUTABLE_CACHE_CONTROL,
        "content-disposition": `inline; filename="${banner.publicId}.${banner.extension}"`,
        "content-security-policy": "default-src 'none'; sandbox",
        "cross-origin-resource-policy": "cross-origin",
        etag,
        "x-content-type-options": "nosniff",
      },
      status: 200,
    });
  })
);

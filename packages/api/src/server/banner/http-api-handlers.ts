import * as Effect from "effect/Effect";
import { HttpApiBuilder } from "effect/http-api";
import * as Match from "effect/Match";

import {
  BannerBadRequest,
  BannerConflict,
  BannerForbidden,
  BannerNotFound,
  BannerPersistenceUnavailable,
  BannerUnauthorized,
} from "../../protocol/banner/http-api-contract.ts";
import { AppHttpApi } from "../../protocol/http-api-contract.ts";
import type {
  ApplicationConflict,
  ApplicationDependencyUnavailable,
  ApplicationForbidden,
  ApplicationInvalidInput,
  ApplicationNotFound,
} from "../../services/application-errors.ts";
import {
  deleteBanner,
  listAllBanners,
  listOwnBanners,
  uploadBanner,
} from "../../services/banner/banner-service.ts";
import { buildAuthorizationPolicy } from "../auth/authorization-policy.ts";

const { requireAdminSession, requireVerifiedSession } =
  buildAuthorizationPolicy({
    forbidden: () => new BannerForbidden({ message: "FORBIDDEN" }),
    unauthorized: () => new BannerUnauthorized({ message: "UNAUTHORIZED" }),
    unverified: () =>
      new BannerForbidden({ message: "Konto oczekuje na weryfikację" }),
  });

type BannerServiceError =
  | ApplicationConflict
  | ApplicationDependencyUnavailable
  | ApplicationForbidden
  | ApplicationInvalidInput
  | ApplicationNotFound;

const mapBannerError = (error: BannerServiceError) =>
  Match.value(error).pipe(
    Match.tagsExhaustive({
      ApplicationConflict: (conflict) =>
        new BannerConflict({ message: conflict.message }),
      ApplicationDependencyUnavailable: (unavailable) =>
        new BannerPersistenceUnavailable({ operation: unavailable.operation }),
      ApplicationForbidden: (forbidden) =>
        new BannerForbidden({ message: forbidden.message }),
      ApplicationInvalidInput: (invalid) =>
        new BannerBadRequest({ message: invalid.message }),
      ApplicationNotFound: (notFound) =>
        new BannerNotFound({ message: notFound.message }),
    })
  );

/** Transport handlers for authenticated Margonem profile banner management. */
export const BannerHttpApiHandlers = HttpApiBuilder.group(
  AppHttpApi,
  "banner",
  (handlers) =>
    handlers
      .handle("listOwnBanners", () =>
        Effect.gen(function* listOwnBannersHandler() {
          const session = yield* requireVerifiedSession();

          return yield* listOwnBanners({ userId: session.user.id }).pipe(
            Effect.mapError(mapBannerError)
          );
        })
      )
      .handle("listAllBanners", () =>
        Effect.gen(function* listAllBannersHandler() {
          const session = yield* requireAdminSession();

          return yield* listAllBanners({
            actorUserId: session.user.id,
          }).pipe(Effect.mapError(mapBannerError));
        })
      )
      .handle("uploadBanner", ({ payload }) =>
        Effect.gen(function* uploadBannerHandler() {
          const session = yield* requireVerifiedSession();

          return yield* uploadBanner({
            data: payload.data,
            name: payload.name,
            userId: session.user.id,
          }).pipe(Effect.mapError(mapBannerError));
        })
      )
      .handle("deleteBanner", ({ payload }) =>
        Effect.gen(function* deleteBannerHandler() {
          const session = yield* requireVerifiedSession();

          yield* deleteBanner({
            actorIsAdmin: session.user.role === "admin",
            actorUserId: session.user.id,
            id: payload.id,
          }).pipe(Effect.mapError(mapBannerError));
        })
      )
);

import type { QueryClient } from "@tanstack/react-query";
import {
  BannerConflict,
  MAX_BANNERS_PER_USER,
} from "@tepirek-revamped/api/protocol/banner/http-api-contract";
import * as Schema from "effect/Schema";

import {
  deleteBanner,
  listAllBanners,
  listOwnBanners,
  uploadBanner,
} from "@/features/banners/banner-api";
import type {
  BannerIdInput,
  UploadBannerInput,
} from "@/features/banners/banner-api";
import { EffectQueryFailure } from "@/lib/effect-query";
import type { CaughtError } from "@/lib/errors";
import { getErrorMessage } from "@/lib/errors";
import type { AppEffectQuery } from "@/lib/http-api-client-runtime";
import { appEffectQuery } from "@/lib/http-api-client-runtime";

const bannersQueryKey = ["banners"] as const;

const ownBannersQueryKey = ["banners", "own"] as const;

const allBannersQueryKey = ["banners", "all"] as const;

interface BannerMutationCallbacks {
  readonly onError?: (error: Error) => void;
  readonly onRefreshError?: (error: Error) => void;
}

const isBannerConflict = Schema.is(BannerConflict);

/** Maps upload failures, giving the 20-banner quota conflict dedicated copy. */
export const getBannerUploadErrorMessage = (error: CaughtError) => {
  const failure: unknown =
    error instanceof EffectQueryFailure ? error.failure : error;

  if (isBannerConflict(failure)) {
    return failure.message.length > 0
      ? failure.message
      : `Osiągnięto limit ${MAX_BANNERS_PER_USER} banerów. Usuń istniejący baner, aby wgrać nowy.`;
  }

  return getErrorMessage(
    error,
    "Nie udało się wgrać banera. Spróbuj ponownie."
  );
};

const invalidateBanners = async (
  queryClient: QueryClient,
  callbacks: BannerMutationCallbacks
) => {
  try {
    await queryClient.invalidateQueries(
      { queryKey: bannersQueryKey },
      { throwOnError: true }
    );
  } catch (error: unknown) {
    const refreshError =
      error instanceof Error ? error : new Error("Banner list refresh failed");

    callbacks.onRefreshError?.(refreshError);
  }
};

/** Query options for the current verified user's own profile banners. */
export const ownBannersQueryOptions = (
  effectQuery: AppEffectQuery = appEffectQuery
) =>
  effectQuery.queryOptions({
    queryFn: () => listOwnBanners(),
    queryKey: ownBannersQueryKey,
  });

/** Query options for all guild profile banners (admin only). */
export const allBannersQueryOptions = (
  effectQuery: AppEffectQuery = appEffectQuery
) =>
  effectQuery.queryOptions({
    queryFn: () => listAllBanners(),
    queryKey: allBannersQueryKey,
  });

/** Mutation options for uploading a new profile banner and refreshing banner lists. */
export const uploadBannerMutationOptions = (
  queryClient: QueryClient,
  effectQuery: AppEffectQuery = appEffectQuery,
  callbacks: BannerMutationCallbacks = {}
) =>
  effectQuery.mutationOptions({
    mutationFn: (payload: UploadBannerInput) => uploadBanner(payload),
    mutationKey: ["banners", "upload"] as const,
    onError: (error: Error) => {
      callbacks.onError?.(error);
    },
    onSuccess: async () => {
      await invalidateBanners(queryClient, callbacks);
    },
    retry: false,
  });

/** Mutation options for deleting a profile banner and refreshing banner lists. */
export const deleteBannerMutationOptions = (
  queryClient: QueryClient,
  effectQuery: AppEffectQuery = appEffectQuery,
  callbacks: BannerMutationCallbacks = {}
) =>
  effectQuery.mutationOptions({
    mutationFn: (input: BannerIdInput) => deleteBanner(input),
    mutationKey: ["banners", "delete"] as const,
    onError: (error: Error) => {
      callbacks.onError?.(error);
    },
    onSuccess: async () => {
      await invalidateBanners(queryClient, callbacks);
    },
    retry: false,
  });

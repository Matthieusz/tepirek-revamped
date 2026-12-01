import {
  BannerBadRequest,
  BannerConflict,
} from "@tepirek-revamped/api/protocol/banner/http-api-contract";
import { describe, expect, it } from "vite-plus/test";

import { getBannerUploadErrorMessage } from "./banner-queries";

describe("getBannerUploadErrorMessage", () => {
  it("preserves the quota conflict message for BannerConflict", () => {
    const error = new BannerConflict({
      message:
        "Osiągnięto limit 20 banerów. Usuń istniejący baner, aby wgrać nowy.",
    });

    expect(getBannerUploadErrorMessage(error)).toBe(
      "Osiągnięto limit 20 banerów. Usuń istniejący baner, aby wgrać nowy."
    );
  });

  it("maps validation errors and falls back safely for unknown errors", () => {
    expect(
      getBannerUploadErrorMessage(
        new BannerBadRequest({
          message: "Obsługiwane formaty obrazów to PNG, JPG, WebP oraz GIF.",
        })
      )
    ).toBe("Obsługiwane formaty obrazów to PNG, JPG, WebP oraz GIF.");

    expect(getBannerUploadErrorMessage(new Error("internal error"))).toBe(
      "Nie udało się wgrać banera. Spróbuj ponownie."
    );
  });
});

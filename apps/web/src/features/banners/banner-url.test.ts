import { MAX_BANNER_SIZE_BYTES } from "@tepirek-revamped/api/protocol/banner/http-api-contract";
import { describe, expect, it } from "vite-plus/test";

import {
  buildBannerPublicUrl,
  buildMargonemBbCode,
  deriveDefaultBannerName,
  formatBannerSize,
  validateBannerFile,
} from "./banner-url";

describe("banner URL and file helpers", () => {
  it("builds absolute URLs and Margonem BBCode", () => {
    const url = buildBannerPublicUrl(
      "/banners/0123456789abcdef00112233.gif",
      "https://api.tepirek.pl/"
    );

    expect(url).toBe(
      "https://api.tepirek.pl/banners/0123456789abcdef00112233.gif"
    );
    expect(buildMargonemBbCode(url)).toBe(
      "[img]https://api.tepirek.pl/banners/0123456789abcdef00112233.gif[/img]"
    );
  });

  it("formats file sizes and derives default banner names", () => {
    expect(formatBannerSize(512)).toBe("512 B");
    expect(formatBannerSize(204_800)).toBe("200 KB");
    expect(formatBannerSize(2 * 1024 * 1024)).toBe("2,00 MB");
    expect(deriveDefaultBannerName("klanowy-baner.gif")).toBe("klanowy-baner");
    expect(deriveDefaultBannerName(".png")).toBe("Baner");
  });

  it("validates file size and supported MIME types", () => {
    expect(validateBannerFile({ size: 0, type: "image/png" })).toBe(
      "Wybrany plik jest pusty."
    );
    expect(
      validateBannerFile({
        size: MAX_BANNER_SIZE_BYTES + 1,
        type: "image/gif",
      })
    ).toBe("Maksymalny rozmiar pliku to 5 MB.");
    expect(validateBannerFile({ size: 1200, type: "image/svg+xml" })).toBe(
      "Obsługiwane formaty obrazów to PNG, JPG, WebP oraz GIF."
    );
    expect(validateBannerFile({ size: 1200, type: "image/gif" })).toBeNull();
  });
});

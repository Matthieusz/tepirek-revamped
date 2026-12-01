import { describe, expect, it } from "vite-plus/test";

import {
  BannerImageInspection,
  buildBannerPublicPath,
  bytesToBannerPublicId,
  inspectBannerImage,
  MAX_BANNER_NAME_LENGTH,
  MAX_BANNER_SIZE_BYTES,
  normalizeBannerName,
  parseBannerFileName,
} from "./banner-image.ts";

const makePngBytes = (width: number, height: number) => {
  const bytes = new Uint8Array(32);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);

  return bytes;
};

const makeGifBytes = (
  version: "87a" | "89a",
  width: number,
  height: number
) => {
  const bytes = new Uint8Array(16);
  const header = `GIF${version}`;

  for (let index = 0; index < header.length; index += 1) {
    bytes[index] = header.charCodeAt(index);
  }

  const view = new DataView(bytes.buffer);
  view.setUint16(6, width, true);
  view.setUint16(8, height, true);

  return bytes;
};

const makeJpegBytes = (width: number, height: number) =>
  new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x10,
    0x4a,
    0x46,
    0x49,
    0x46,
    0x00,
    0x01,
    0x01,
    0x00,
    0x00,
    0x01,
    0x00,
    0x01,
    0x00,
    0x00,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    0x03,
    0x01,
    0x11,
    0x00,
    0x02,
    0x11,
    0x01,
    0x03,
    0x11,
    0x01,
    0xff,
    0xd9,
  ]);

const makeVp8xWebpBytes = (width: number, height: number) => {
  const bytes = new Uint8Array(30);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  bytes.set([0x57, 0x45, 0x42, 0x50], 8);
  bytes.set([0x56, 0x50, 0x38, 0x58], 12);
  const encodedWidth = width - 1;
  const encodedHeight = height - 1;
  bytes[24] = encodedWidth & 0xff;
  bytes[25] = (encodedWidth >> 8) & 0xff;
  bytes[26] = (encodedWidth >> 16) & 0xff;
  bytes[27] = encodedHeight & 0xff;
  bytes[28] = (encodedHeight >> 8) & 0xff;
  bytes[29] = (encodedHeight >> 16) & 0xff;

  return bytes;
};

describe("inspectBannerImage", () => {
  it("recognizes PNG, GIF, JPEG, and WebP magic bytes with pixel dimensions", () => {
    expect(inspectBannerImage(makePngBytes(600, 120))).toEqual(
      BannerImageInspection.Valid({
        extension: "png",
        height: 120,
        mimeType: "image/png",
        sizeBytes: 32,
        width: 600,
      })
    );

    expect(inspectBannerImage(makeGifBytes("89a", 468, 60))).toEqual(
      BannerImageInspection.Valid({
        extension: "gif",
        height: 60,
        mimeType: "image/gif",
        sizeBytes: 16,
        width: 468,
      })
    );

    expect(inspectBannerImage(makeGifBytes("87a", 300, 100))).toEqual(
      BannerImageInspection.Valid({
        extension: "gif",
        height: 100,
        mimeType: "image/gif",
        sizeBytes: 16,
        width: 300,
      })
    );

    expect(inspectBannerImage(makeJpegBytes(800, 200))).toEqual(
      BannerImageInspection.Valid({
        extension: "jpg",
        height: 200,
        mimeType: "image/jpeg",
        sizeBytes: 41,
        width: 800,
      })
    );

    expect(inspectBannerImage(makeVp8xWebpBytes(512, 128))).toEqual(
      BannerImageInspection.Valid({
        extension: "webp",
        height: 128,
        mimeType: "image/webp",
        sizeBytes: 30,
        width: 512,
      })
    );
  });

  it("rejects empty files, oversized files, and non-image payloads such as SVG/HTML", () => {
    expect(inspectBannerImage(new Uint8Array())).toEqual(
      BannerImageInspection.Empty()
    );

    const oversized = new Uint8Array(MAX_BANNER_SIZE_BYTES + 1);
    oversized.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    expect(inspectBannerImage(oversized)).toEqual(
      BannerImageInspection.TooLarge({
        maxBytes: MAX_BANNER_SIZE_BYTES,
        sizeBytes: MAX_BANNER_SIZE_BYTES + 1,
      })
    );

    const svgBytes = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    );
    expect(inspectBannerImage(svgBytes)).toEqual(
      BannerImageInspection.UnsupportedFormat()
    );
  });
});

describe("banner naming and public path parsing", () => {
  it("normalizes banner names within bounds", () => {
    expect(normalizeBannerName("  Mój baner  ")).toBe("Mój baner");
    expect(normalizeBannerName("   ")).toBeNull();
    expect(
      normalizeBannerName("a".repeat(MAX_BANNER_NAME_LENGTH + 1))
    ).toBeNull();
  });

  it("encodes public IDs and parses only canonical public filenames", () => {
    const bytes = new Uint8Array([
      0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef, 0x00, 0x11, 0x22, 0x33,
    ]);
    const publicId = bytesToBannerPublicId(bytes);

    expect(publicId).toBe("0123456789abcdef00112233");
    expect(buildBannerPublicPath(publicId, "gif")).toBe(
      "/banners/0123456789abcdef00112233.gif"
    );
    expect(parseBannerFileName(`${publicId}.gif`)).toEqual({
      extension: "gif",
      publicId,
    });

    for (const invalid of [
      "../secret.png",
      "0123456789abcdef00112233.svg",
      "0123456789ABCDEF00112233.png",
      "short.png",
      "0123456789abcdef00112233",
    ]) {
      expect(parseBannerFileName(invalid)).toBeNull();
    }
  });
});

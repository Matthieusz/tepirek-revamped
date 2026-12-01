import * as Data from "effect/Data";
import * as Schema from "effect/Schema";

/** Maximum uploaded banner file size in bytes (5 MiB). */
export const MAX_BANNER_SIZE_BYTES = 5 * 1024 * 1024;

/** Maximum number of banners a single verified user may keep uploaded. */
export const MAX_BANNERS_PER_USER = 20;

/** Maximum display name length for a profile banner. */
export const MAX_BANNER_NAME_LENGTH = 80;

/** Number of cryptographically random bytes used to construct a public banner ID. */
export const BANNER_PUBLIC_ID_BYTE_LENGTH = 12;

/** Supported banner image MIME types. */
export const ALLOWED_BANNER_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;

/** Canonical file extensions corresponding to supported banner MIME types. */
export const ALLOWED_BANNER_EXTENSIONS = ["png", "jpg", "webp", "gif"] as const;

/** Schema for a supported profile banner MIME type. */
export const BannerMimeType = Schema.Literals(ALLOWED_BANNER_MIME_TYPES);

export type BannerMimeType = typeof BannerMimeType.Type;

/** Schema for a supported canonical profile banner file extension. */
export const BannerExtension = Schema.Literals(ALLOWED_BANNER_EXTENSIONS);

export type BannerExtension = typeof BannerExtension.Type;

const BANNER_PUBLIC_ID_PATTERN = /^[\da-f]{24}$/u;

const BANNER_FILE_NAME_PATTERN = /^([\da-f]{24})\.(png|jpg|webp|gif)$/u;

/** Unguessable 24-character lowercase hex identifier exposed in public banner URLs. */
export const BannerPublicId = Schema.String.check(
  Schema.isPattern(BANNER_PUBLIC_ID_PATTERN)
).pipe(Schema.brand("BannerPublicId"));

export type BannerPublicId = typeof BannerPublicId.Type;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

const GIF87A_SIGNATURE = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61] as const;

const GIF89A_SIGNATURE = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61] as const;

const JPEG_SIGNATURE = [0xff, 0xd8, 0xff] as const;

const RIFF_SIGNATURE = [0x52, 0x49, 0x46, 0x46] as const;

const WEBP_SIGNATURE = [0x57, 0x45, 0x42, 0x50] as const;

const VP8_CHUNK = [0x56, 0x50, 0x38, 0x20] as const;

const VP8L_CHUNK = [0x56, 0x50, 0x38, 0x4c] as const;

const VP8X_CHUNK = [0x56, 0x50, 0x38, 0x58] as const;

const JPEG_SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

const isStandaloneJpegMarker = (marker: number) =>
  marker === 0x01 ||
  marker === 0xd8 ||
  marker === 0xd9 ||
  (marker >= 0xd0 && marker <= 0xd7);

const matchesBytesAt = (
  bytes: Uint8Array,
  offset: number,
  signature: readonly number[]
) => {
  if (bytes.byteLength < offset + signature.length) {
    return false;
  }

  for (const [index, expected] of signature.entries()) {
    if (bytes[offset + index] !== expected) {
      return false;
    }
  }

  return true;
};

const readUint16BE = (bytes: Uint8Array, offset: number) =>
  ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);

const readUint16LE = (bytes: Uint8Array, offset: number) =>
  (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);

const readUint24LE = (bytes: Uint8Array, offset: number) =>
  (bytes[offset] ?? 0) |
  ((bytes[offset + 1] ?? 0) << 8) |
  ((bytes[offset + 2] ?? 0) << 16);

const readUint32BE = (bytes: Uint8Array, offset: number) =>
  (((bytes[offset] ?? 0) << 24) |
    ((bytes[offset + 1] ?? 0) << 16) |
    ((bytes[offset + 2] ?? 0) << 8) |
    (bytes[offset + 3] ?? 0)) >>>
  0;

interface ImageDimensions {
  readonly height: number | null;
  readonly width: number | null;
}

const emptyDimensions: ImageDimensions = { height: null, width: null };

const validDimensions = (width: number, height: number) =>
  (width > 0 && height > 0
    ? { height, width }
    : emptyDimensions) satisfies ImageDimensions;

const parsePngDimensions = (bytes: Uint8Array) => {
  if (bytes.byteLength < 24) {
    return emptyDimensions;
  }

  return validDimensions(readUint32BE(bytes, 16), readUint32BE(bytes, 20));
};

const parseGifDimensions = (bytes: Uint8Array) => {
  if (bytes.byteLength < 10) {
    return emptyDimensions;
  }

  return validDimensions(readUint16LE(bytes, 6), readUint16LE(bytes, 8));
};

const parseJpegDimensions = (bytes: Uint8Array) => {
  let offset = 2;

  while (offset + 4 <= bytes.byteLength) {
    if (bytes[offset] !== 0xff) {
      return emptyDimensions;
    }

    while (offset < bytes.byteLength && bytes[offset] === 0xff) {
      offset += 1;
    }

    if (offset >= bytes.byteLength) {
      return emptyDimensions;
    }

    const marker = bytes[offset] ?? 0;
    offset += 1;

    if (isStandaloneJpegMarker(marker)) {
      continue;
    }

    if (offset + 2 > bytes.byteLength) {
      return emptyDimensions;
    }

    const segmentLength = readUint16BE(bytes, offset);

    if (segmentLength < 2 || offset + segmentLength > bytes.byteLength) {
      return emptyDimensions;
    }

    if (JPEG_SOF_MARKERS.has(marker)) {
      if (segmentLength < 7) {
        return emptyDimensions;
      }

      const height = readUint16BE(bytes, offset + 3);
      const width = readUint16BE(bytes, offset + 5);

      return validDimensions(width, height);
    }

    offset += segmentLength;
  }

  return emptyDimensions;
};

const parseWebpDimensions = (bytes: Uint8Array) => {
  if (bytes.byteLength < 16) {
    return emptyDimensions;
  }

  if (matchesBytesAt(bytes, 12, VP8X_CHUNK) && bytes.byteLength >= 30) {
    const width = readUint24LE(bytes, 24) + 1;
    const height = readUint24LE(bytes, 27) + 1;

    return validDimensions(width, height);
  }

  if (matchesBytesAt(bytes, 12, VP8L_CHUNK) && bytes.byteLength >= 25) {
    if (bytes[20] !== 0x2f) {
      return emptyDimensions;
    }

    const b0 = bytes[21] ?? 0;
    const b1 = bytes[22] ?? 0;
    const b2 = bytes[23] ?? 0;
    const b3 = bytes[24] ?? 0;
    const width = (b0 | ((b1 & 0x3f) << 8)) + 1;
    const height = (((b1 & 0xc0) >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10)) + 1;

    return validDimensions(width, height);
  }

  if (matchesBytesAt(bytes, 12, VP8_CHUNK) && bytes.byteLength >= 30) {
    const isStartCode =
      bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a;

    if (!isStartCode) {
      return emptyDimensions;
    }

    const width = readUint16LE(bytes, 26) & 0x3f_ff;
    const height = readUint16LE(bytes, 28) & 0x3f_ff;

    return validDimensions(width, height);
  }

  return emptyDimensions;
};

/** Result of inspecting raw uploaded bytes against supported banner formats and limits. */
export type BannerImageInspection = Data.TaggedEnum<{
  readonly Empty: Record<never, never>;
  readonly TooLarge: {
    readonly maxBytes: number;
    readonly sizeBytes: number;
  };
  readonly UnsupportedFormat: Record<never, never>;
  readonly Valid: {
    readonly extension: BannerExtension;
    readonly height: number | null;
    readonly mimeType: BannerMimeType;
    readonly sizeBytes: number;
    readonly width: number | null;
  };
}>;

/** Constructors and matchers for banner image inspection outcomes. */
export const BannerImageInspection = Data.taggedEnum<BannerImageInspection>();

/** Inspects magic bytes, size bounds, and pixel dimensions of an uploaded image buffer. */
export const inspectBannerImage = (bytes: Uint8Array) => {
  const sizeBytes = bytes.byteLength;

  if (sizeBytes === 0) {
    return BannerImageInspection.Empty();
  }

  if (sizeBytes > MAX_BANNER_SIZE_BYTES) {
    return BannerImageInspection.TooLarge({
      maxBytes: MAX_BANNER_SIZE_BYTES,
      sizeBytes,
    });
  }

  if (matchesBytesAt(bytes, 0, PNG_SIGNATURE)) {
    const { height, width } = parsePngDimensions(bytes);

    return BannerImageInspection.Valid({
      extension: "png",
      height,
      mimeType: "image/png",
      sizeBytes,
      width,
    });
  }

  if (
    matchesBytesAt(bytes, 0, GIF87A_SIGNATURE) ||
    matchesBytesAt(bytes, 0, GIF89A_SIGNATURE)
  ) {
    const { height, width } = parseGifDimensions(bytes);

    return BannerImageInspection.Valid({
      extension: "gif",
      height,
      mimeType: "image/gif",
      sizeBytes,
      width,
    });
  }

  if (matchesBytesAt(bytes, 0, JPEG_SIGNATURE)) {
    const { height, width } = parseJpegDimensions(bytes);

    return BannerImageInspection.Valid({
      extension: "jpg",
      height,
      mimeType: "image/jpeg",
      sizeBytes,
      width,
    });
  }

  if (
    matchesBytesAt(bytes, 0, RIFF_SIGNATURE) &&
    matchesBytesAt(bytes, 8, WEBP_SIGNATURE)
  ) {
    const { height, width } = parseWebpDimensions(bytes);

    return BannerImageInspection.Valid({
      extension: "webp",
      height,
      mimeType: "image/webp",
      sizeBytes,
      width,
    });
  }

  return BannerImageInspection.UnsupportedFormat();
};

/** Normalizes and validates a banner display name; returns null when empty or too long. */
export const normalizeBannerName = (rawName: string) => {
  const trimmed = rawName.trim();

  if (trimmed.length === 0 || trimmed.length > MAX_BANNER_NAME_LENGTH) {
    return null;
  }

  return trimmed;
};

/** Encodes cryptographically random bytes into a branded public banner ID. */
export const bytesToBannerPublicId = (bytes: Uint8Array) => {
  let hex = "";

  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }

  return Schema.decodeSync(BannerPublicId)(hex);
};

/** Builds the stable public HTTP path used to embed a banner on Margonem profiles. */
export const buildBannerPublicPath = (
  publicId: BannerPublicId,
  extension: BannerExtension
) => `/banners/${publicId}.${extension}`;

interface ParsedBannerFileName {
  readonly extension: BannerExtension;
  readonly publicId: BannerPublicId;
}

/** Parses and validates `<publicId>.<ext>` from the public image serving route. */
export const parseBannerFileName = (fileName: string) => {
  const match = BANNER_FILE_NAME_PATTERN.exec(fileName);

  if (match === null) {
    return null;
  }

  const [, rawPublicId, rawExtension] = match;

  if (rawPublicId === undefined || rawExtension === undefined) {
    return null;
  }

  return {
    extension: Schema.decodeUnknownSync(BannerExtension)(rawExtension),
    publicId: Schema.decodeSync(BannerPublicId)(rawPublicId),
  } satisfies ParsedBannerFileName;
};

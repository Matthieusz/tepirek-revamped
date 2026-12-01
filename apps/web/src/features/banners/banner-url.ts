import {
  ALLOWED_BANNER_MIME_TYPES,
  MAX_BANNER_NAME_LENGTH,
  MAX_BANNER_SIZE_BYTES,
} from "@tepirek-revamped/api/protocol/banner/http-api-contract";

import { serverUrl } from "@/lib/env";

const TRAILING_SLASHES = /\/+$/u;

const FILE_EXTENSION_SUFFIX = /\.[^.]+$/u;

const ALLOWED_MIME_SET = new Set<string>(ALLOWED_BANNER_MIME_TYPES);

/** Builds the absolute public URL served by the API host for a stored banner. */
export const buildBannerPublicUrl = (
  publicPath: string,
  baseUrl: string = serverUrl
) => {
  const normalizedBase = baseUrl.replace(TRAILING_SLASHES, "");
  const normalizedPath = publicPath.startsWith("/")
    ? publicPath
    : `/${publicPath}`;

  return `${normalizedBase}${normalizedPath}`;
};

/** Formats a banner URL as Margonem profile BBCode. */
export const buildMargonemBbCode = (url: string) => `[img]${url}[/img]`;

/** Formats a byte count into a readable Polish file-size label. */
export const formatBannerSize = (sizeBytes: number) => {
  if (sizeBytes < 1024) {
    return `${sizeBytes} B`;
  }

  if (sizeBytes < 1024 * 1024) {
    return `${Math.round(sizeBytes / 1024)} KB`;
  }

  return `${(sizeBytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
};

/** Derives a sensible initial banner label from an uploaded file name. */
export const deriveDefaultBannerName = (fileName: string) => {
  const withoutExtension = fileName.replace(FILE_EXTENSION_SUFFIX, "").trim();

  if (withoutExtension.length === 0) {
    return "Baner";
  }

  return withoutExtension.slice(0, MAX_BANNER_NAME_LENGTH);
};

/** Validates browser-selected file metadata before reading bytes for upload. */
export const validateBannerFile = (file: Pick<File, "size" | "type">) => {
  if (file.size === 0) {
    return "Wybrany plik jest pusty.";
  }

  if (file.size > MAX_BANNER_SIZE_BYTES) {
    return "Maksymalny rozmiar pliku to 5 MB.";
  }

  if (file.type.length > 0 && !ALLOWED_MIME_SET.has(file.type)) {
    return "Obsługiwane formaty obrazów to PNG, JPG, WebP oraz GIF.";
  }

  return null;
};

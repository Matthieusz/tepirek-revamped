import { randomBytes, randomUUID } from "node:crypto";

import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

const randomByteArray = (size: number) =>
  Effect.sync(() => new Uint8Array(randomBytes(size)));

function uuidGenerator(options?: {
  readonly format?: "string" | undefined;
}): Effect.Effect<string>;
function uuidGenerator<Format extends "bytes" | "string">(options: {
  readonly format: Format;
}): Effect.Effect<Format extends "bytes" ? Uint8Array : string>;
function uuidGenerator(options?: {
  readonly format?: "bytes" | "string" | undefined;
}) {
  return Effect.sync(() =>
    options?.format === "bytes"
      ? new Uint8Array(randomBytes(16))
      : String(randomUUID())
  );
}

/** Node crypto-backed SecureRandom layer for API integration and handler tests. */
export const testSecureRandomLayer = Layer.succeed(
  SecureRandom.SecureRandom,
  SecureRandom.SecureRandom.of({
    intBetween: (min, max) =>
      Effect.sync(() => {
        const span = Math.max(1, max - min + 1);
        const value = randomBytes(4).readUInt32BE(0) % span;

        return min + value;
      }),
    randomBytes: randomByteArray,
    shuffle: (elements) => Effect.sync(() => [...elements]),
    ulid: Effect.sync(() => randomUUID()),
    uuidV4: uuidGenerator,
    uuidV7: uuidGenerator,
  })
);

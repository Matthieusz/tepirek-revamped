import { brandedPositiveInt } from "./squad-builder/positive-int.ts";

/** A persisted announcement row id. */
export const AnnouncementId = brandedPositiveInt(
  "AnnouncementId",
  "AnnouncementId"
);

export type AnnouncementId = typeof AnnouncementId.Type;

/** A persisted auction signup row id. */
export const AuctionSignupId = brandedPositiveInt(
  "AuctionSignupId",
  "AuctionSignupId"
);

export type AuctionSignupId = typeof AuctionSignupId.Type;

/** A persisted profile banner row id. */
export const BannerId = brandedPositiveInt("BannerId", "BannerId");

export type BannerId = typeof BannerId.Type;

/** A persisted hero bet row id. */
export const BetId = brandedPositiveInt("BetId", "BetId");

export type BetId = typeof BetId.Type;

/** A persisted event row id. */
export const EventId = brandedPositiveInt("EventId", "EventId");

export type EventId = typeof EventId.Type;

/** A persisted hero row id. */
export const HeroId = brandedPositiveInt("HeroId", "HeroId");

export type HeroId = typeof HeroId.Type;

/** A persisted profession row id. */
export const ProfessionId = brandedPositiveInt("ProfessionId", "ProfessionId");

export type ProfessionId = typeof ProfessionId.Type;

/** A persisted skill range row id. */
export const SkillRangeId = brandedPositiveInt("SkillRangeId", "SkillRangeId");

export type SkillRangeId = typeof SkillRangeId.Type;

/** A persisted skill row id. */
export const SkillId = brandedPositiveInt("SkillId", "SkillId");

export type SkillId = typeof SkillId.Type;

/** A persisted todo row id. */
export const TodoId = brandedPositiveInt("TodoId", "TodoId");

export type TodoId = typeof TodoId.Type;

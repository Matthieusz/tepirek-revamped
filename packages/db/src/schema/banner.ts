import {
  bytea,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

import { auth } from "./auth.ts";

export const profileBanner = pgTable(
  "profile_banner",
  {
    createdAt: timestamp("created_at").notNull(),
    data: bytea("data").notNull(),
    extension: text("extension").notNull(),
    height: integer("height"),
    id: serial("id").primaryKey(),
    mimeType: text("mime_type").notNull(),
    name: text("name").notNull(),
    publicId: text("public_id").notNull().unique(),
    sizeBytes: integer("size_bytes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => auth.user.id, { onDelete: "cascade" }),
    width: integer("width"),
  },
  (table) => [
    index("profile_banner_user_id_idx").on(table.userId),
    index("profile_banner_created_at_idx").on(table.createdAt),
  ]
);

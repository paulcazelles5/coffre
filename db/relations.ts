import { relations } from "drizzle-orm";
import { users, vaultItems } from "./schema";

export const usersRelations = relations(users, ({ many }) => ({
  vaultItems: many(vaultItems),
}));

export const vaultItemsRelations = relations(vaultItems, ({ one }) => ({
  owner: one(users, {
    fields: [vaultItems.ownerId],
    references: [users.id],
  }),
}));

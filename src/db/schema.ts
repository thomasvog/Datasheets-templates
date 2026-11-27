import { relations } from 'drizzle-orm';
import { integer, jsonb, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';
import type { DatasheetDocument } from '../types/datasheet.ts';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const datasheets = pgTable('datasheets', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  tag: text('tag').notNull(),
  documentTitle: text('document_title').notNull(),
  equipmentType: text('equipment_type').notNull().default(''),
  project: text('project').notNull().default(''),
  category: text('category').notNull(),
  document: jsonb('document').$type<DatasheetDocument>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  datasheets: many(datasheets),
}));

export const datasheetsRelations = relations(datasheets, ({ one }) => ({
  owner: one(users, {
    fields: [datasheets.userId],
    references: [users.id],
  }),
}));

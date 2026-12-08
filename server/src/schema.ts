import { relations, sql } from "drizzle-orm";
import {
  bigint,
  index,
  integer,
  pgTable,
  serial,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Postgres port of the prototype schema, adapted to COEXIST with the
 * pre-existing tables in the live Supabase project (see SCHEMA_NOTES.md).
 * Money is integer cents. All timestamps are bigint milliseconds since
 * epoch (JS Date.getTime()).
 *
 * Changes vs the prototype (deliberate):
 * - App users live in the pre-existing `profiles` table; `profiles.id` is
 *   TEXT = Supabase Auth user id (uuid string). `password_hash`/`salt`
 *   and the prototype's own verification-code columns are GONE — passwords
 *   and OTP email live in Supabase Auth now.
 * - `sessions` is kept (unused) — Supabase JWTs replace DB sessions.
 * - Ownership columns added (nullable so pre-existing rows stay valid):
 *   companies.owner_id, cart_items.user_id, favorites.user_id,
 *   orders.user_id, bookings.user_id, conversations.user_id,
 *   subscriptions.user_id.
 * - `email_otp_attempts` is new (verification rate-limit enforcement).
 * - NO foreign-key constraints are emitted by the migration (the live
 *   tables' id types are unverified); Drizzle `references()` below only
 *   documents intent and drives relations. Indexes are added with
 *   IF NOT EXISTS. See SCHEMA_NOTES.md.
 */

const createdAt = () =>
  bigint("created_at", { mode: "number" })
    .notNull()
    .$defaultFn(() => Date.now());

/**
 * App users live in the PRE-EXISTING `profiles` table (created 2026-09-29
 * by an earlier attempt — 1 supplier row). Its `id` IS the Supabase Auth
 * user id (uuid string), which is the link the Auth contract requires.
 * Pre-existing columns NOT declared here (cnpj, stripe_account_id,
 * stripe_onboarded, …) are left untouched by Drizzle — inserts/updates
 * never write them. See server/src/SCHEMA_NOTES.md for the mapping and
 * the reconciliation checklist (column names/types are UNVERIFIED —
 * the live DB could not be inspected from here).
 *
 * The prototype's own verification columns (verification_code_hash, …)
 * are gone: Supabase Auth sends the real 6-digit OTP email; the code is
 * never stored here. OTP rate-limit state lives in email_otp_attempts.
 * `password_hash`/`salt` are gone too — passwords live in Supabase Auth.
 */
export const profiles = pgTable(
  "profiles",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    phone: text("phone"),
    accountType: text("account_type", { enum: ["cliente", "empresa"] })
      .notNull()
      .default("cliente"),
    emailVerifiedAt: bigint("email_verified_at", { mode: "number" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("profiles_email_unique").on(t.email)],
);

export const sessions = pgTable("sessions", {
  id: serial("id").primaryKey(),
  token: text("token").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => profiles.id),
  createdAt: createdAt(),
});

export const companies = pgTable(
  "companies",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    city: text("city").notNull(),
    neighborhood: text("neighborhood"),
    verified: integer("verified").notNull().default(0),
    cancellationPolicy: text("cancellation_policy").notNull().default(""),
    description: text("description").notNull(),
    ratingX10: integer("rating_x10").notNull().default(50),
    reviewsCount: integer("reviews_count").notNull().default(0),
    plan: text("plan", { enum: ["none", "semestral", "anual"] })
      .notNull()
      .default("none"),
    planExpiresAt: bigint("plan_expires_at", { mode: "number" }),
    ownerId: text("owner_id").references(() => profiles.id),
    createdAt: createdAt(),
  },
  (t) => [index("companies_owner_id_idx").on(t.ownerId)],
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: serial("id").primaryKey(),
    companyId: integer("company_id")
      .notNull()
      .references(() => companies.id),
    userId: text("user_id").references(() => profiles.id),
    plan: text("plan", { enum: ["semestral", "anual"] }).notNull(),
    priceCents: integer("price_cents").notNull(),
    paymentMethod: text("payment_method", { enum: ["pix", "cartao"] }).notNull(),
    status: text("status", { enum: ["pago"] }).notNull().default("pago"),
    startsAt: bigint("starts_at", { mode: "number" }).notNull(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("subscriptions_company_id_idx").on(t.companyId),
    index("subscriptions_user_id_idx").on(t.userId),
  ],
);

export const listings = pgTable(
  "listings",
  {
    id: serial("id").primaryKey(),
    companyId: integer("company_id")
      .notNull()
      .references(() => companies.id),
    title: text("title").notNull(),
    category: text("category").notNull(),
    kind: text("kind", { enum: ["aluguel", "servico", "venda"] }).notNull(),
    priceCents: integer("price_cents").notNull(),
    unit: text("unit").notNull(),
    city: text("city").notNull(),
    neighborhood: text("neighborhood"),
    lat: integer("lat_x1e6"),
    lng: integer("lng_x1e6"),
    imageKey: text("image_key"),
    gallery: text("gallery").notNull().default(""),
    cancellationPolicy: text("cancellation_policy").notNull().default(""),
    description: text("description").notNull(),
    occasions: text("occasions").notNull().default(""),
    featured: integer("featured").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index("listings_company_id_idx").on(t.companyId),
    index("listings_category_idx").on(t.category),
  ],
);

export const cartItems = pgTable(
  "cart_items",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").references(() => profiles.id),
    listingId: integer("listing_id")
      .notNull()
      .references(() => listings.id),
    qty: integer("qty").notNull().default(1),
    eventDate: text("event_date"),
    createdAt: createdAt(),
  },
  (t) => [index("cart_items_user_id_idx").on(t.userId)],
);

export const bookings = pgTable(
  "bookings",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").references(() => profiles.id),
    listingId: integer("listing_id")
      .notNull()
      .references(() => listings.id),
    eventDate: text("event_date").notNull(),
    startTime: text("start_time").notNull(),
    guests: integer("guests").notNull(),
    status: text("status", { enum: ["confirmado", "cancelado"] })
      .notNull()
      .default("confirmado"),
    createdAt: createdAt(),
  },
  (t) => [
    index("bookings_listing_id_idx").on(t.listingId),
    index("bookings_user_id_idx").on(t.userId),
    // A confirmed booking holds its date: two confirmed bookings for the
    // same listing+date can never coexist, even under concurrency.
    // (Partial unique index; cancelled bookings don't block the date.)
    uniqueIndex("bookings_confirmed_unique")
      .on(t.listingId, t.eventDate)
      .where(sql`status = 'confirmado'`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").references(() => profiles.id),
    subtotalCents: integer("subtotal_cents").notNull(),
    feeCents: integer("fee_cents").notNull(),
    totalCents: integer("total_cents").notNull(),
    paymentMethod: text("payment_method", { enum: ["pix", "cartao"] }).notNull(),
    status: text("status", { enum: ["pago"] }).notNull().default("pago"),
    createdAt: createdAt(),
  },
  (t) => [index("orders_user_id_idx").on(t.userId)],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id),
    listingId: integer("listing_id")
      .notNull()
      .references(() => listings.id),
    title: text("title").notNull(),
    qty: integer("qty").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
    eventDate: text("event_date"),
  },
  (t) => [index("order_items_order_id_idx").on(t.orderId)],
);

export const conversations = pgTable(
  "conversations",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").references(() => profiles.id),
    companyId: integer("company_id")
      .notNull()
      .references(() => companies.id),
    listingId: integer("listing_id").references(() => listings.id),
    createdAt: createdAt(),
  },
  (t) => [index("conversations_user_id_idx").on(t.userId)],
);

export const messages = pgTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => conversations.id),
    sender: text("sender", { enum: ["eu", "empresa"] }).notNull(),
    text: text("text").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("messages_conversation_id_idx").on(t.conversationId)],
);

export const reviews = pgTable(
  "reviews",
  {
    id: serial("id").primaryKey(),
    listingId: integer("listing_id")
      .notNull()
      .references(() => listings.id),
    authorName: text("author_name").notNull(),
    rating: integer("rating").notNull(),
    comment: text("comment").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("reviews_listing_id_idx").on(t.listingId)],
);

export const favorites = pgTable(
  "favorites",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").references(() => profiles.id),
    listingId: integer("listing_id")
      .notNull()
      .references(() => listings.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("favorites_user_id_idx").on(t.userId),
    uniqueIndex("favorites_user_listing_unique").on(t.userId, t.listingId),
  ],
);

export const blockedDates = pgTable(
  "blocked_dates",
  {
    id: serial("id").primaryKey(),
    listingId: integer("listing_id")
      .notNull()
      .references(() => listings.id),
    date: text("date").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("blocked_dates_listing_date_unique").on(t.listingId, t.date),
  ],
);

/** OTP rate-limit state for Supabase email verification (server-side). */
export const emailOtpAttempts = pgTable(
  "email_otp_attempts",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull(),
    attempts: integer("attempts").notNull().default(0),
    lastSentAt: bigint("last_sent_at", { mode: "number" }),
    windowStartedAt: bigint("window_started_at", { mode: "number" }),
  },
  (t) => [uniqueIndex("email_otp_attempts_email_unique").on(t.email)],
);

export const profilesRelations = relations(profiles, ({ many }) => ({
  companies: many(companies),
  cartItems: many(cartItems),
  favorites: many(favorites),
  orders: many(orders),
  bookings: many(bookings),
  conversations: many(conversations),
  subscriptions: many(subscriptions),
}));

export const companiesRelations = relations(companies, ({ one, many }) => ({
  owner: one(profiles, { fields: [companies.ownerId], references: [profiles.id] }),
  listings: many(listings),
  subscriptions: many(subscriptions),
}));

export const listingsRelations = relations(listings, ({ one, many }) => ({
  company: one(companies, {
    fields: [listings.companyId],
    references: [companies.id],
  }),
  reviews: many(reviews),
  cartItems: many(cartItems),
  bookings: many(bookings),
  blockedDates: many(blockedDates),
  favorites: many(favorites),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(profiles, { fields: [orders.userId], references: [profiles.id] }),
  items: many(orderItems),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  listing: one(listings, {
    fields: [orderItems.listingId],
    references: [listings.id],
  }),
}));

export const conversationsRelations = relations(
  conversations,
  ({ one, many }) => ({
    user: one(profiles, {
      fields: [conversations.userId],
      references: [profiles.id],
    }),
    company: one(companies, {
      fields: [conversations.companyId],
      references: [companies.id],
    }),
    messages: many(messages),
  }),
);

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
}));

export const cartItemsRelations = relations(cartItems, ({ one }) => ({
  user: one(profiles, { fields: [cartItems.userId], references: [profiles.id] }),
  listing: one(listings, {
    fields: [cartItems.listingId],
    references: [listings.id],
  }),
}));

export const bookingsRelations = relations(bookings, ({ one }) => ({
  user: one(profiles, { fields: [bookings.userId], references: [profiles.id] }),
  listing: one(listings, {
    fields: [bookings.listingId],
    references: [listings.id],
  }),
}));

export const favoritesRelations = relations(favorites, ({ one }) => ({
  user: one(profiles, { fields: [favorites.userId], references: [profiles.id] }),
  listing: one(listings, {
    fields: [favorites.listingId],
    references: [listings.id],
  }),
}));

export const reviewsRelations = relations(reviews, ({ one }) => ({
  listing: one(listings, {
    fields: [reviews.listingId],
    references: [listings.id],
  }),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  company: one(companies, {
    fields: [subscriptions.companyId],
    references: [companies.id],
  }),
  user: one(profiles, { fields: [subscriptions.userId], references: [profiles.id] }),
}));

export const blockedDatesRelations = relations(blockedDates, ({ one }) => ({
  listing: one(listings, {
    fields: [blockedDates.listingId],
    references: [listings.id],
  }),
}));

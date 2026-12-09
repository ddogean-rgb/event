import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Postgres port of the prototype schema, adapted to COEXIST with the
 * pre-existing tables in the live Supabase project — and, since 2026-12-08,
 * adapted to their VERIFIED real columns (see SCHEMA_NOTES.md).
 * Money is integer cents. New tables use bigint-millisecond timestamps
 * (JS Date.getTime()); the 5 reused tables use timestamptz `created_at`.
 *
 * Changes vs the prototype (deliberate):
 * - App users live in the pre-existing `profiles` table; `profiles.id` is
 *   UUID = Supabase Auth user id. `password_hash`/`salt` and the
 *   prototype's own verification-code columns are GONE — passwords and
 *   the confirmation LINK email live in Supabase Auth now.
 * - `sessions` is kept (unused) — Supabase JWTs replace DB sessions.
 * - Ownership columns added (nullable so pre-existing rows stay valid):
 *   companies.owner_id, cart_items.user_id, favorites.user_id,
 *   orders.user_id, bookings.user_id, conversations.user_id,
 *   subscriptions.user_id.
 * - `email_otp_attempts` is new (60 s resend-cooldown state for the
 *   confirmation-link email — see its comment below).
 * - NO foreign-key constraints are emitted by the migration (the
 *   pre-existing tables' constraints are whatever Supabase created);
 *   Drizzle `references()` below only documents intent and drives
 *   relations. Indexes are added with IF NOT EXISTS. See SCHEMA_NOTES.md.
 *
 * Verified live schema (2026-12-08, Supabase SQL editor) vs assumptions:
 * - profiles: id uuid, role text NOT NULL (NOT account_type), full_name
 *   text (NOT name), NO email / phone / account_type / email_verified_at
 *   columns. email, phone, email_verified_at are added by the migration
 *   as nullable; role is the app's account type ('cliente' | 'empresa',
 *   with the pre-existing value 'fornecedor' read as 'empresa').
 * - listings: id bigint, created_at timestamptz, title, location text,
 *   category, price text, price_amount numeric, rating double,
 *   reviews bigint, image text, description, owner_id uuid,
 *   latitude/longitude double. NO company_id / kind / price_cents / unit /
 *   city / neighborhood / lat_x1e6 / lng_x1e6 / image_key / gallery /
 *   occasions / featured / cancellation_policy — those are added by the
 *   migration as nullable and are the app's source of truth.
 * - bookings: id bigint, user_id uuid NOT NULL, listing_id bigint NOT
 *   NULL, status text NOT NULL, created_at timestamptz NOT NULL,
 *   event_date date, paid boolean NOT NULL, stripe_session_id text.
 *   NO start_time / guests — added by the migration as nullable.
 *   `paid` is always set to true by checkout (orders are simulated paid).
 * - messages: id bigint, booking_id bigint NOT NULL, sender_id uuid NOT
 *   NULL, content text NOT NULL, created_at timestamptz NOT NULL.
 *   NO conversation_id / sender / text. The app chat is per-conversation,
 *   so conversation_id is added by the migration (nullable) and
 *   booking_id is relaxed to nullable (see migration comment) — a
 *   conversation exists before any booking, so no real booking_id can be
 *   supplied. The app writes the real booking id whenever the user
 *   already has one for the conversation's listing.
 * - reviews: id bigint, booking_id bigint NOT NULL, listing_id bigint
 *   NOT NULL, user_id uuid NOT NULL, rating integer NOT NULL,
 *   comment text, created_at timestamptz NOT NULL. NO author_name —
 *   added by the migration as nullable. Reviews are public (the reviewer
 *   may be anonymous and may have no booking), so booking_id and user_id
 *   are relaxed to nullable (see migration comment); the app writes the
 *   real values whenever the reviewer is authenticated / has a booking.
 */

const createdAt = () =>
  bigint("created_at", { mode: "number" })
    .notNull()
    .$defaultFn(() => Date.now());

/** timestamptz `created_at` of the 5 reused tables (verified live type). */
const createdAtTz = () =>
  timestamp("created_at", { withTimezone: true })
    .notNull()
    .$defaultFn(() => new Date());

/**
 * App users live in the PRE-EXISTING `profiles` table (created 2026-09-29
 * by an earlier attempt — 1 supplier row, full_name "Geanluca", role
 * "fornecedor"). Its `id` IS the Supabase Auth user id (uuid), which is
 * the link the Auth contract requires.
 * Pre-existing columns NOT declared here (cnpj, stripe_account_id,
 * stripe_onboarded) are left untouched by Drizzle — inserts/updates
 * never write them. See server/src/SCHEMA_NOTES.md.
 *
 * The prototype's own verification columns (verification_code_hash, …)
 * are gone: Supabase Auth sends the confirmation LINK email; no code is
 * ever stored here. Resend-cooldown state lives in email_otp_attempts.
 * `password_hash`/`salt` are gone too — passwords live in Supabase Auth.
 *
 * NOTE: the live table has NO `email` column. The migration adds it
 * (nullable). The 2026-09-29 row therefore has email NULL, so the
 * merge-by-email rule in upsertProfileFromAuth cannot find it — it stays
 * untouched until Geanluca decides what to do with it.
 */
export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id").primaryKey(),
    email: text("email"),
    fullName: text("full_name"),
    phone: text("phone"),
    role: text("role", { enum: ["cliente", "empresa", "fornecedor"] })
      .notNull()
      .default("cliente"),
    emailVerifiedAt: bigint("email_verified_at", { mode: "number" }),
    createdAt: createdAtTz(),
  },
  (t) => [uniqueIndex("profiles_email_unique").on(t.email)],
);

export const sessions = pgTable("sessions", {
  id: serial("id").primaryKey(),
  token: text("token").notNull(),
  userId: uuid("user_id")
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
    ownerId: uuid("owner_id").references(() => profiles.id),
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
    userId: uuid("user_id").references(() => profiles.id),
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

/**
 * Listings live in the PRE-EXISTING `listings` table (3 demo-like rows
 * from 2026-09-10, ids 1–3, owner_id NULL). Columns the live table
 * already has: id bigint, title, location, category, price text,
 * price_amount numeric, rating double, reviews bigint, image text,
 * description, owner_id uuid, latitude/longitude double, created_at
 * timestamptz. Columns added by the migration (nullable): company_id,
 * kind, price_cents, unit, city, neighborhood, image_key, gallery,
 * cancellation_policy, occasions, featured.
 *
 * The 3 old rows have company_id NULL and are skipped by getCatalog
 * (see actions.ts) — they stay invisible until linked to a company.
 * When a listing is linked later, the app falls back to the live
 * columns: price_amount → price_cents, location → city, rating/reviews
 * → displayed rating/count. `image` (Unsplash URL) is NOT surfaced —
 * the client resolves image_key through its own IMAGES map.
 */
export const listings = pgTable(
  "listings",
  {
    id: bigint("id", { mode: "number" })
      .primaryKey()
      .generatedByDefaultAsIdentity(),
    companyId: integer("company_id").references(() => companies.id),
    title: text("title").notNull(),
    category: text("category").notNull(),
    kind: text("kind", { enum: ["aluguel", "servico", "venda"] }).notNull(),
    priceCents: integer("price_cents").notNull(),
    unit: text("unit").notNull(),
    /** Live column: price in reais as numeric (e.g. 4500). Fallback for priceCents on old rows. */
    priceAmount: numeric("price_amount"),
    /** Live column: free-text location, e.g. "São Paulo, SP". Fallback for city on old rows. */
    location: text("location"),
    city: text("city").notNull(),
    neighborhood: text("neighborhood"),
    /** Live columns: coordinates in DEGREES (not micro-degrees). */
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    imageKey: text("image_key"),
    gallery: text("gallery").notNull().default(""),
    cancellationPolicy: text("cancellation_policy").notNull().default(""),
    description: text("description").notNull(),
    occasions: text("occasions").notNull().default(""),
    featured: integer("featured").notNull().default(0),
    /** Live column: stored average rating (old rows). Fallback when no app reviews exist. */
    rating: doublePrecision("rating"),
    /** Live column: stored review count (old rows). Fallback when no app reviews exist. */
    reviewsCount: bigint("reviews", { mode: "number" }),
    ownerId: uuid("owner_id").references(() => profiles.id),
    createdAt: createdAtTz(),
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
    userId: uuid("user_id").references(() => profiles.id),
    listingId: bigint("listing_id", { mode: "number" })
      .notNull()
      .references(() => listings.id),
    qty: integer("qty").notNull().default(1),
    eventDate: text("event_date"),
    createdAt: createdAt(),
  },
  (t) => [index("cart_items_user_id_idx").on(t.userId)],
);

/**
 * Bookings live in the PRE-EXISTING `bookings` table (0 rows). Live
 * columns: id bigint, user_id uuid NOT NULL, listing_id bigint NOT
 * NULL, status text NOT NULL, created_at timestamptz NOT NULL,
 * event_date date, paid boolean NOT NULL, stripe_session_id text
 * (stripe_session_id is never written by this backend).
 * start_time / guests are added by the migration (nullable).
 * `paid` is set to true by checkout — orders are simulated as paid.
 */
export const bookings = pgTable(
  "bookings",
  {
    id: bigint("id", { mode: "number" })
      .primaryKey()
      .generatedByDefaultAsIdentity(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id),
    listingId: bigint("listing_id", { mode: "number" })
      .notNull()
      .references(() => listings.id),
    eventDate: date("event_date").notNull(),
    startTime: text("start_time").notNull(),
    guests: integer("guests").notNull(),
    status: text("status", { enum: ["confirmado", "cancelado"] })
      .notNull()
      .default("confirmado"),
    paid: boolean("paid").notNull().default(false),
    createdAt: createdAtTz(),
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
    userId: uuid("user_id").references(() => profiles.id),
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
    listingId: bigint("listing_id", { mode: "number" })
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
    userId: uuid("user_id").references(() => profiles.id),
    companyId: integer("company_id")
      .notNull()
      .references(() => companies.id),
    listingId: bigint("listing_id", { mode: "number" }).references(
      () => listings.id,
    ),
    createdAt: createdAt(),
  },
  (t) => [index("conversations_user_id_idx").on(t.userId)],
);

/**
 * Messages live in the PRE-EXISTING `messages` table (0 rows). Live
 * columns: id bigint, booking_id bigint NOT NULL, sender_id uuid NOT
 * NULL, content text NOT NULL, created_at timestamptz NOT NULL.
 * conversation_id is added by the migration (nullable) — the app chat
 * is per-conversation. booking_id is relaxed to nullable by the
 * migration (see its comment): a conversation exists before any
 * booking, so no real booking_id can be supplied; the app writes the
 * real booking id whenever the user already has one for the
 * conversation's listing. sender_id is the author's profile id
 * (the user for "eu", the company owner for "empresa" replies).
 */
export const messages = pgTable(
  "messages",
  {
    id: bigint("id", { mode: "number" })
      .primaryKey()
      .generatedByDefaultAsIdentity(),
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => conversations.id),
    bookingId: bigint("booking_id", { mode: "number" }).references(
      () => bookings.id,
    ),
    senderId: uuid("sender_id")
      .notNull()
      .references(() => profiles.id),
    content: text("content").notNull(),
    createdAt: createdAtTz(),
  },
  (t) => [index("messages_conversation_id_idx").on(t.conversationId)],
);

/**
 * Reviews live in the PRE-EXISTING `reviews` table (0 rows). Live
 * columns: id bigint, booking_id bigint NOT NULL, listing_id bigint
 * NOT NULL, user_id uuid NOT NULL, rating integer NOT NULL,
 * comment text, created_at timestamptz NOT NULL. author_name is added
 * by the migration (nullable). Reviews are public — the reviewer may
 * be anonymous and may have no booking — so booking_id and user_id
 * are relaxed to nullable by the migration (see its comment); the app
 * writes the real values whenever the reviewer is authenticated and/or
 * has a booking for the listing.
 */
export const reviews = pgTable(
  "reviews",
  {
    id: bigint("id", { mode: "number" })
      .primaryKey()
      .generatedByDefaultAsIdentity(),
    bookingId: bigint("booking_id", { mode: "number" }).references(
      () => bookings.id,
    ),
    listingId: bigint("listing_id", { mode: "number" })
      .notNull()
      .references(() => listings.id),
    userId: uuid("user_id").references(() => profiles.id),
    authorName: text("author_name").notNull(),
    rating: integer("rating").notNull(),
    comment: text("comment").notNull(),
    createdAt: createdAtTz(),
  },
  (t) => [index("reviews_listing_id_idx").on(t.listingId)],
);

export const favorites = pgTable(
  "favorites",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id").references(() => profiles.id),
    listingId: bigint("listing_id", { mode: "number" })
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
    listingId: bigint("listing_id", { mode: "number" })
      .notNull()
      .references(() => listings.id),
    date: text("date").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("blocked_dates_listing_date_unique").on(t.listingId, t.date),
  ],
);

/**
 * Resend-cooldown state for Supabase email verification (server-side).
 * Only `lastSentAt` is used: `resendVerificationEmail` enforces the 60 s
 * cooldown per email. The legacy `attempts` / `windowStartedAt` columns
 * counted 6-digit-code attempts; there is no code anymore (link flow),
 * so they are kept in the table only for migration compatibility and are
 * never read or written. No migration change is needed for this.
 */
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
  sentMessages: many(messages),
  reviews: many(reviews),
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
  owner: one(profiles, { fields: [listings.ownerId], references: [profiles.id] }),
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
  booking: one(bookings, {
    fields: [messages.bookingId],
    references: [bookings.id],
  }),
  sender: one(profiles, {
    fields: [messages.senderId],
    references: [profiles.id],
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
  booking: one(bookings, {
    fields: [reviews.bookingId],
    references: [bookings.id],
  }),
  user: one(profiles, { fields: [reviews.userId], references: [profiles.id] }),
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

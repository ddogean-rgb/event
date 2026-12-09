import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { type Db } from "./db";
import {
  ApiError,
  notFound,
  rateLimited,
} from "./lib/errors";
import {
  requireVerifiedEmail,
  type AuthUser,
} from "./lib/auth";
import { getSupabaseAdmin, getSupabaseAnon } from "./lib/supabase";
import * as schema from "./schema";

export type { AuthUser };

/**
 * HTTP action handlers for the "event" marketplace.
 *
 * Dispatch contract: POST /api/actions {action, args} — see index.ts.
 * Auth is supplied per-request by the Auth builder's getAuthUser (JWT);
 * this module never reads tokens itself.
 *
 * Ownership model (fixes prototype §8.1 — everything was global/shared):
 * - companies.owner_id = app user id (Supabase Auth uuid, TEXT).
 * - cart_items, favorites, orders, bookings, conversations, subscriptions
 *   carry user_id and are always filtered by the authenticated user.
 * - Public reads need no auth: getCatalog, getListingReviews,
 *   getAvailability, getCompanyProfile, getPlans.
 * - `seedCatalog` is INTENTIONALLY NOT an action: demo seeding runs only
 *   from server/src/seed.ts, by an operator, with `--demo` (see that
 *   file). POST /api/actions { action: "seedCatalog" } returns 400
 *   "Ação desconhecida". The prototype seeded on app mount; production
 *   starts with zero demo data.
 * - Everything that reads/mutates a user's own data requires auth.
 * - checkout, subscribeToPlan, registerCompany, createListing require a
 *   VERIFIED email (403 otherwise) — enforced server-side (prototype
 *   gated this only in the UI).
 */

export interface Ctx {
  db: Db;
  authUser: AuthUser | null;
}

export type ActionHandler = (args: any, ctx: Ctx) => Promise<unknown>;

export const PLAN_KEYS = ["semestral", "anual"] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];

export const PLAN_DEFS: Record<
  PlanKey,
  { label: string; months: number; priceCents: number }
> = {
  semestral: { label: "Semestral", months: 6, priceCents: 199700 },
  anual: { label: "Anual", months: 12, priceCents: 299700 },
};

export const CATEGORY_KEYS = [
  "espacos",
  "buffet",
  "confeitaria",
  "bebidas",
  "equipamentos",
  "brinquedos",
  "decoracao",
  "fotografia",
  "musica",
  "beleza",
  "cerimonial",
  "flores",
  "transporte",
  "apoio",
] as const;

export const OCCASION_KEYS = [
  "casamento",
  "aniversario",
  "infantil",
  "debutante",
  "formatura",
  "corporativo",
  "cha-bebe",
  "confraternizacao",
  "religioso",
] as const;

const categoryEnum = z.enum(CATEGORY_KEYS);
const occasionEnum = z.enum(OCCASION_KEYS);
const planEnum = z.enum(["none", "semestral", "anual"]);
const planKeyEnum = z.enum(["semestral", "anual"]);
const kindEnum = z.enum(["aluguel", "servico", "venda"]);
const paymentMethodEnum = z.enum(["pix", "cartao"]);

const VERIFICATION_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_WINDOW_MS = 60 * 60 * 1000;

const iso = (v: number | Date | null | undefined): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString() : new Date(v).toISOString();

/**
 * Live `profiles.role` → app account type. The pre-existing value
 * 'fornecedor' (supplier) means the same as 'empresa' for the app.
 */
function mapRole(role: string | null): "cliente" | "empresa" {
  return role === "fornecedor" || role === "empresa" ? "empresa" : "cliente";
}

type ListingRow = typeof schema.listings.$inferSelect;

/**
 * Price in cents for a listing row. New listings always carry
 * price_cents; the 3 pre-existing rows only have price_amount (reais,
 * numeric) — fall back to it so they price correctly if ever linked
 * to a company.
 */
function listingPriceCents(l: ListingRow): number {
  if (l.priceCents != null) return l.priceCents;
  if (l.priceAmount != null) return Math.round(Number(l.priceAmount) * 100);
  return 0;
}

/** Kind for a listing row. Pre-existing rows have no kind — default to rental. */
function listingKind(l: ListingRow): "aluguel" | "servico" | "venda" {
  return l.kind === "servico" || l.kind === "venda" ? l.kind : "aluguel";
}

function isPlanActive(c: {
  plan: string;
  planExpiresAt: number | null;
}): boolean {
  if (c.plan !== "semestral" && c.plan !== "anual") return false;
  if (!c.planExpiresAt) return false;
  return c.planExpiresAt > Date.now();
}

function addMonthsTo(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  d.setMonth(d.getMonth() + months);
  return d;
}

/** 10% service fee on the TOTAL paid, taxable items only (prototype rule). */
function totalsOf(subtotalCents: number): {
  feeCents: number;
  totalCents: number;
} {
  const totalCents = Math.round(subtotalCents / 0.9);
  return { feeCents: totalCents - subtotalCents, totalCents };
}

function totalsForItems(
  items: Array<{ amountCents: number; hasActivePlan: boolean }>,
) {
  let subtotalCents = 0;
  let exemptSubtotalCents = 0;
  let taxableSubtotalCents = 0;
  for (const item of items) {
    subtotalCents += item.amountCents;
    if (item.hasActivePlan) exemptSubtotalCents += item.amountCents;
    else taxableSubtotalCents += item.amountCents;
  }
  const { feeCents, totalCents: taxableTotal } = totalsOf(taxableSubtotalCents);
  return {
    subtotalCents,
    exemptSubtotalCents,
    taxableSubtotalCents,
    feeCents,
    totalCents: exemptSubtotalCents + taxableTotal,
  };
}

/**
 * Auth guards. These THROW A `Response` (401/403, JSON `{error}`) following
 * the Auth builder's pattern in lib/auth.ts — the dispatcher (index.ts)
 * catches `err instanceof Response` and returns it as the HTTP response.
 * Never throw ApiError for auth failures: a 401/403 must surface exactly.
 */
function requireAuth(ctx: Ctx): AuthUser {
  if (!ctx.authUser) {
    throw new Response(
      JSON.stringify({ error: "Não autenticado. Faça login para continuar." }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  }
  return ctx.authUser;
}

/** Server-side email-verification gate (prototype only gated in the UI). */
function requireVerified(ctx: Ctx): AuthUser {
  const user = requireAuth(ctx);
  requireVerifiedEmail(user); // throws Response 403 when unverified
  return user;
}

type UserRow = typeof schema.profiles.$inferSelect;

function toUserOut(u: UserRow) {
  return {
    id: u.id,
    name: u.fullName ?? "",
    email: u.email ?? "",
    phone: u.phone,
    accountType: mapRole(u.role),
    emailVerified: u.emailVerifiedAt != null,
    emailVerifiedAt: iso(u.emailVerifiedAt),
  };
}

async function getUserRow(
  db: Db,
  userId: string,
): Promise<UserRow | undefined> {
  const rows = await db
    .select()
    .from(schema.profiles)
    .where(eq(schema.profiles.id, userId))
    .limit(1);
  return rows[0];
}

type Executor = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

async function occupiedDates(
  ex: Executor,
  listingId: number,
): Promise<Set<string>> {
  const bookingRows = await ex
    .select()
    .from(schema.bookings)
    .where(
      and(
        eq(schema.bookings.listingId, listingId),
        eq(schema.bookings.status, "confirmado"),
      ),
    );
  const blockedRows = await ex
    .select()
    .from(schema.blockedDates)
    .where(eq(schema.blockedDates.listingId, listingId));
  const dates = new Set<string>();
  for (const b of bookingRows) dates.add(b.eventDate);
  for (const b of blockedRows) dates.add(b.date);
  return dates;
}

async function assertDateAvailable(
  ex: Executor,
  listingId: number,
  date: string,
): Promise<void> {
  const occupied = await occupiedDates(ex, listingId);
  if (occupied.has(date)) {
    throw new ApiError(
      400,
      "Esta data já está ocupada para este anúncio. Escolha outra data no calendário de disponibilidade.",
    );
  }
}

/**
 * The live `messages`/`reviews` tables link each row to a booking
 * (booking_id). When the user already has a booking for the listing,
 * return its id so the insert carries the real value; otherwise null
 * (booking_id is nullable after the migration relaxes it — a chat or a
 * review exists before any booking, so no real id can be supplied).
 * Never fabricates a booking.
 */
async function bookingIdForChat(
  ex: Executor,
  userId: string,
  listingId: number | null | undefined,
): Promise<number | null> {
  if (listingId == null) return null;
  const rows = await ex
    .select({ id: schema.bookings.id })
    .from(schema.bookings)
    .where(
      and(
        eq(schema.bookings.userId, userId),
        eq(schema.bookings.listingId, listingId),
      ),
    )
    .orderBy(desc(schema.bookings.id))
    .limit(1);
  return rows[0]?.id ?? null;
}

const COMPANY_REPLIES = [
  "Olá! Obrigado pelo contato. Temos disponibilidade — pode me passar a data do seu evento?",
  "Perfeito! Para essa data conseguimos atender. Quer que eu monte uma proposta com tudo incluso?",
  "Fechando pelo app, o pagamento é seguro. Se a empresa for assinante de plano, não há taxa de serviço na venda; sem plano, a taxa é de 10% do total e já aparece detalhada no pedido, sem custo escondido.",
  "Consigo segurar a data por 48 horas sem custo. Se quiser, já deixo reservado para você.",
  "Ótimo! Qualquer outra dúvida sobre o anúncio é só chamar por aqui.",
];

async function loadCatalog(db: Db) {
  const companyRows = await db
    .select()
    .from(schema.companies)
    .orderBy(desc(schema.companies.ratingX10));
  const listingRows = await db
    .select()
    .from(schema.listings)
    .orderBy(desc(schema.listings.featured), desc(schema.listings.id));
  const reviewRows = await db.select().from(schema.reviews);
  const aggByListing = new Map<number, { sum: number; count: number }>();
  for (const r of reviewRows) {
    const agg = aggByListing.get(r.listingId) ?? { sum: 0, count: 0 };
    agg.sum += r.rating;
    agg.count += 1;
    aggByListing.set(r.listingId, agg);
  }
  const byId = new Map(companyRows.map((c) => [c.id, c]));
  return {
    companies: companyRows.map((c) => ({
      id: c.id,
      name: c.name,
      category: c.category,
      city: c.city,
      neighborhood: c.neighborhood,
      verified: c.verified === 1,
      cancellationPolicy: c.cancellationPolicy,
      description: c.description,
      rating: c.ratingX10 / 10,
      reviewsCount: c.reviewsCount,
      memberSince: iso(c.createdAt) as string,
      plan: c.plan as "none" | "semestral" | "anual",
      planExpiresAt: iso(c.planExpiresAt),
      hasActivePlan: isPlanActive(c),
    })),
    listings: listingRows.flatMap((l) => {
      // Pre-existing rows have company_id NULL (no `event` company) —
      // they stay invisible in the catalog until linked to a company.
      const company = l.companyId == null ? undefined : byId.get(l.companyId);
      if (!company) return [];
      const agg = aggByListing.get(l.id);
      const galleryKeys = l.gallery ? l.gallery.split(",").filter(Boolean) : [];
      return [
        {
          id: l.id,
          companyId: l.companyId,
          companyName: company.name,
          companyRating: company.ratingX10 / 10,
          companyReviews: company.reviewsCount,
          companyVerified: company.verified === 1,
          companyPlan: company.plan as "none" | "semestral" | "anual",
          companyHasActivePlan: isPlanActive(company),
          companyPlanExpiresAt: iso(company.planExpiresAt),
          title: l.title,
          category: l.category,
          kind: listingKind(l),
          priceCents: listingPriceCents(l),
          unit: l.unit ?? "por evento",
          city: l.city ?? l.location ?? "",
          neighborhood: l.neighborhood,
          lat: l.latitude ?? null,
          lng: l.longitude ?? null,
          imageKey: l.imageKey,
          gallery: l.imageKey
            ? [l.imageKey, ...galleryKeys.filter((k) => k !== l.imageKey)]
            : galleryKeys,
          cancellationPolicy: l.cancellationPolicy || company.cancellationPolicy,
          description: l.description,
          occasions: l.occasions ? l.occasions.split(",").filter(Boolean) : [],
          featured: l.featured === 1,
          rating:
            agg && agg.count > 0
              ? Math.round((agg.sum / agg.count) * 10) / 10
              : l.rating != null
                ? Math.round(l.rating * 10) / 10
                : company.ratingX10 / 10,
          reviewsCount: agg ? agg.count : (l.reviewsCount ?? 0),
        },
      ];
    }),
  };
}

/** Company must exist AND belong to the user (404 either way — no leaking). */
async function getOwnedCompany(
  db: Db,
  companyId: number,
  userId: string,
) {
  const rows = await db
    .select()
    .from(schema.companies)
    .where(
      and(
        eq(schema.companies.id, companyId),
        eq(schema.companies.ownerId, userId),
      ),
    )
    .limit(1);
  const company = rows[0];
  if (!company) throw notFound("Empresa não encontrada.");
  return company;
}

async function getListingOr404(db: Db, listingId: number) {
  const rows = await db
    .select()
    .from(schema.listings)
    .where(eq(schema.listings.id, listingId))
    .limit(1);
  const listing = rows[0];
  if (!listing) throw notFound("Anúncio não encontrado.");
  return listing;
}

async function getOwnedConversation(
  db: Db,
  conversationId: number,
  userId: string,
) {
  const rows = await db
    .select()
    .from(schema.conversations)
    .where(
      and(
        eq(schema.conversations.id, conversationId),
        eq(schema.conversations.userId, userId),
      ),
    )
    .limit(1);
  const conv = rows[0];
  if (!conv) throw notFound("Conversa não encontrada.");
  return conv;
}

const emptyObj = z.object({});

export const ACTIONS: Record<string, { schema: z.ZodType; handler: ActionHandler }> = {
  getCatalog: {
    schema: emptyObj,
    handler: async (_args, ctx) => loadCatalog(ctx.db),
  },

  registerCompany: {
    schema: z.object({
      name: z.string().trim().min(2).max(80),
      category: categoryEnum,
      city: z.string().trim().min(2).max(60),
      neighborhood: z.string().trim().max(60).optional(),
      cancellationPolicy: z.string().trim().max(500).optional(),
      description: z.string().trim().min(10).max(300),
    }),
    handler: async (args, ctx) => {
      const user = requireVerified(ctx);
      const result = await ctx.db
        .insert(schema.companies)
        .values({
          name: args.name,
          category: args.category,
          city: args.city,
          neighborhood: args.neighborhood?.trim() ? args.neighborhood.trim() : null,
          verified: 0,
          cancellationPolicy: args.cancellationPolicy?.trim() ?? "",
          description: args.description,
          ratingX10: 50,
          reviewsCount: 0,
          plan: "none",
          planExpiresAt: null,
          ownerId: user.id,
        })
        .returning({ id: schema.companies.id });
      const row = result[0];
      if (!row) throw new ApiError(500, "registerCompany: insert falhou");
      return { id: row.id };
    },
  },

  createListing: {
    schema: z.object({
      companyId: z.number().int().positive(),
      title: z.string().trim().min(4).max(90),
      category: categoryEnum,
      kind: kindEnum,
      priceReais: z.number().positive().max(1000000),
      unit: z.string().trim().min(2).max(30),
      city: z.string().trim().min(2).max(60),
      neighborhood: z.string().trim().max(60).optional(),
      cancellationPolicy: z.string().trim().max(500).optional(),
      description: z.string().trim().min(10).max(400),
      occasions: z.array(occasionEnum).max(9).default([]),
    }),
    handler: async (args, ctx) => {
      const user = requireVerified(ctx);
      await getOwnedCompany(ctx.db, args.companyId, user.id);
      const result = await ctx.db
        .insert(schema.listings)
        .values({
          companyId: args.companyId,
          title: args.title,
          category: args.category,
          kind: args.kind,
          priceCents: Math.round(args.priceReais * 100),
          unit: args.unit,
          city: args.city,
          // Live `location` column (free text, e.g. "São Paulo, SP") —
          // kept in sync with city for anything reading the table directly.
          location: args.city,
          neighborhood: args.neighborhood?.trim() ? args.neighborhood.trim() : null,
          latitude: null,
          longitude: null,
          imageKey: null,
          gallery: "",
          cancellationPolicy: args.cancellationPolicy?.trim() ?? "",
          description: args.description,
          occasions: args.occasions.join(","),
          featured: 0,
          ownerId: user.id,
        })
        .returning({ id: schema.listings.id });
      const row = result[0];
      if (!row) throw new ApiError(500, "createListing: insert falhou");
      return { id: row.id };
    },
  },

  getCart: {
    schema: emptyObj,
    handler: async (_args, ctx) => {
      const user = requireAuth(ctx);
      const items = await ctx.db
        .select()
        .from(schema.cartItems)
        .where(eq(schema.cartItems.userId, user.id))
        .orderBy(asc(schema.cartItems.id));
      const listingRows = await ctx.db.select().from(schema.listings);
      const companyRows = await ctx.db.select().from(schema.companies);
      const listingById = new Map(listingRows.map((l) => [l.id, l]));
      const companyById = new Map(companyRows.map((c) => [c.id, c]));
      const out = items.flatMap((item) => {
        const listing = listingById.get(item.listingId);
        if (!listing) return [];
        const company =
          listing.companyId == null
            ? undefined
            : companyById.get(listing.companyId);
        return [
          {
            id: item.id,
            listingId: listing.id,
            title: listing.title,
            companyName: company?.name ?? "",
            companyId: listing.companyId,
            companyPlan: (company?.plan ?? "none") as "none" | "semestral" | "anual",
            companyHasActivePlan: company ? isPlanActive(company) : false,
            kind: listingKind(listing),
            unit: listing.unit ?? "por evento",
            unitPriceCents: listingPriceCents(listing),
            qty: item.qty,
            eventDate: item.eventDate,
            imageKey: listing.imageKey,
          },
        ];
      });
      const totals = totalsForItems(
        out.map((i) => ({
          amountCents: i.unitPriceCents * i.qty,
          hasActivePlan: i.companyHasActivePlan,
        })),
      );
      return { items: out, totals };
    },
  },

  addToCart: {
    schema: z.object({
      listingId: z.number().int().positive(),
      qty: z.number().int().min(1).max(500).default(1),
      eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    handler: async (args, ctx) => {
      const user = requireAuth(ctx);
      const listing = await getListingOr404(ctx.db, args.listingId);
      if (args.eventDate && listing.kind !== "venda") {
        await assertDateAvailable(ctx.db, args.listingId, args.eventDate);
      }
      // FIX (prototype §8.6): merge considers eventDate — the same listing
      // on two different dates is two cart rows, not one merged row.
      const conditions = [
        eq(schema.cartItems.userId, user.id),
        eq(schema.cartItems.listingId, args.listingId),
        args.eventDate
          ? eq(schema.cartItems.eventDate, args.eventDate)
          : sql`cart_items.event_date IS NULL`,
      ];
      const existing = await ctx.db
        .select()
        .from(schema.cartItems)
        .where(and(...conditions));
      const first = existing[0];
      if (first) {
        await ctx.db
          .update(schema.cartItems)
          .set({ qty: first.qty + args.qty })
          .where(eq(schema.cartItems.id, first.id));
        return { id: first.id };
      }
      const result = await ctx.db
        .insert(schema.cartItems)
        .values({
          userId: user.id,
          listingId: args.listingId,
          qty: args.qty,
          eventDate: args.eventDate ?? null,
        })
        .returning({ id: schema.cartItems.id });
      const row = result[0];
      if (!row) throw new ApiError(500, "addToCart: insert falhou");
      return { id: row.id };
    },
  },

  setCartQty: {
    schema: z.object({
      id: z.number().int().positive(),
      qty: z.number().int().min(1).max(500),
    }),
    handler: async (args, ctx): Promise<{ ok: true }> => {
      const user = requireAuth(ctx);
      const updated = await ctx.db
        .update(schema.cartItems)
        .set({ qty: args.qty })
        .where(
          and(
            eq(schema.cartItems.id, args.id),
            eq(schema.cartItems.userId, user.id),
          ),
        )
        .returning({ id: schema.cartItems.id });
      if (updated.length === 0) throw notFound("Item do carrinho não encontrado.");
      return { ok: true };
    },
  },

  removeCartItem: {
    schema: z.object({ id: z.number().int().positive() }),
    handler: async (args, ctx): Promise<{ ok: true }> => {
      const user = requireAuth(ctx);
      const deleted = await ctx.db
        .delete(schema.cartItems)
        .where(
          and(
            eq(schema.cartItems.id, args.id),
            eq(schema.cartItems.userId, user.id),
          ),
        )
        .returning({ id: schema.cartItems.id });
      if (deleted.length === 0) throw notFound("Item do carrinho não encontrado.");
      return { ok: true };
    },
  },

  checkout: {
    schema: z.object({
      paymentMethod: paymentMethodEnum,
      eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      startTime: z.string().regex(/^\d{2}:\d{2}$/).default("14:00"),
      guests: z.number().int().min(1).max(5000).default(50),
    }),
    handler: async (args, ctx) => {
      const user = requireVerified(ctx);
      const db = ctx.db;
      // FIX (prototype §8.7): the whole checkout — availability re-check,
      // order + items + bookings insert, cart clear — runs inside ONE
      // transaction, and a partial unique index on confirmed bookings
      // (listing_id, event_date) makes a double-booking impossible even
      // under concurrency.
      return db.transaction(async (tx) => {
        const items = await tx
          .select()
          .from(schema.cartItems)
          .where(eq(schema.cartItems.userId, user.id))
          .orderBy(asc(schema.cartItems.id));
        if (items.length === 0) {
          throw new ApiError(400, "Seu carrinho está vazio.");
        }
        const listingRows = await tx.select().from(schema.listings);
        const companyRows = await tx.select().from(schema.companies);
        const listingById = new Map(listingRows.map((l) => [l.id, l]));
        const companyById = new Map(companyRows.map((c) => [c.id, c]));

        for (const item of items) {
          const listing = listingById.get(item.listingId);
          if (!listing || listingKind(listing) === "venda") continue;
          const date = item.eventDate ?? args.eventDate ?? null;
          if (date) await assertDateAvailable(tx, listing.id, date);
        }

        const totals = totalsForItems(
          items.flatMap((item) => {
            const listing = listingById.get(item.listingId);
            if (!listing) return [];
            const company =
              listing.companyId == null
                ? undefined
                : companyById.get(listing.companyId);
            return [
              {
                amountCents: listingPriceCents(listing) * item.qty,
                hasActivePlan: company ? isPlanActive(company) : false,
              },
            ];
          }),
        );

        const orderResult = await tx
          .insert(schema.orders)
          .values({
            userId: user.id,
            subtotalCents: totals.subtotalCents,
            feeCents: totals.feeCents,
            totalCents: totals.totalCents,
            paymentMethod: args.paymentMethod,
            status: "pago",
          })
          .returning({ id: schema.orders.id });
        const order = orderResult[0];
        if (!order) throw new ApiError(500, "checkout: pedido não criado");

        let bookingsCreated = 0;
        for (const item of items) {
          const listing = listingById.get(item.listingId);
          if (!listing) continue;
          const date = item.eventDate ?? args.eventDate ?? null;
          await tx.insert(schema.orderItems).values({
            orderId: order.id,
            listingId: listing.id,
            title: listing.title,
            qty: item.qty,
            unitPriceCents: listingPriceCents(listing),
            eventDate: date,
          });
          if (listingKind(listing) !== "venda" && date) {
            await tx.insert(schema.bookings).values({
              userId: user.id,
              listingId: listing.id,
              eventDate: date,
              startTime: args.startTime,
              guests: args.guests,
              status: "confirmado",
              // Live `paid` is NOT NULL: checkout simulates a successful
              // payment (orders are created with status 'pago').
              paid: true,
            });
            bookingsCreated += 1;
          }
        }
        await tx
          .delete(schema.cartItems)
          .where(eq(schema.cartItems.userId, user.id));
        return { orderId: order.id, totals, bookingsCreated };
      });
    },
  },

  getPlans: {
    schema: emptyObj,
    handler: async () => ({
      plans: (Object.entries(PLAN_DEFS) as Array<[PlanKey, (typeof PLAN_DEFS)[PlanKey]]>).map(
        ([key, def]) => ({
          key,
          label: def.label,
          months: def.months,
          priceCents: def.priceCents,
          monthlyCents: Math.round(def.priceCents / def.months),
        }),
      ),
    }),
  },

  subscribeToPlan: {
    schema: z.object({
      companyId: z.number().int().positive(),
      plan: planKeyEnum,
      paymentMethod: paymentMethodEnum,
    }),
    handler: async (args, ctx) => {
      const user = requireVerified(ctx);
      const company = await getOwnedCompany(ctx.db, args.companyId, user.id);
      const def = PLAN_DEFS[args.plan as PlanKey];
      const now = new Date();
      const active = isPlanActive(company);
      // FIX (prototype §8.5): the stored period starts at the real period
      // start — the old expiry when renewing — not at `now`.
      const startsAt = active && company.planExpiresAt
        ? new Date(company.planExpiresAt)
        : now;
      const expiresAt = addMonthsTo(startsAt, def.months);
      const result = await ctx.db
        .insert(schema.subscriptions)
        .values({
          companyId: company.id,
          userId: user.id,
          plan: args.plan,
          priceCents: def.priceCents,
          paymentMethod: args.paymentMethod,
          status: "pago",
          startsAt: startsAt.getTime(),
          expiresAt: expiresAt.getTime(),
        })
        .returning({ id: schema.subscriptions.id });
      const row = result[0];
      if (!row) throw new ApiError(500, "subscribeToPlan: assinatura falhou");
      await ctx.db
        .update(schema.companies)
        .set({ plan: args.plan, planExpiresAt: expiresAt.getTime() })
        .where(eq(schema.companies.id, company.id));
      return {
        subscriptionId: row.id,
        companyId: company.id,
        companyName: company.name,
        plan: args.plan,
        priceCents: def.priceCents,
        startsAt: startsAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
      };
    },
  },

  getSubscriptions: {
    schema: emptyObj,
    handler: async (_args, ctx) => {
      const user = requireAuth(ctx);
      const rows = await ctx.db
        .select()
        .from(schema.subscriptions)
        .where(eq(schema.subscriptions.userId, user.id))
        .orderBy(desc(schema.subscriptions.id));
      const companyRows = await ctx.db.select().from(schema.companies);
      const companyById = new Map(companyRows.map((c) => [c.id, c]));
      return {
        subscriptions: rows.map((s) => ({
          id: s.id,
          companyId: s.companyId,
          companyName: companyById.get(s.companyId)?.name ?? "Empresa",
          plan: s.plan as "semestral" | "anual",
          priceCents: s.priceCents,
          paymentMethod: s.paymentMethod,
          startsAt: iso(s.startsAt) as string,
          expiresAt: iso(s.expiresAt) as string,
          createdAt: iso(s.createdAt) as string,
        })),
      };
    },
  },
  getMyArea: {
    schema: emptyObj,
    handler: async (_args, ctx) => {
      const user = requireAuth(ctx);
      const bookingRows = await ctx.db
        .select()
        .from(schema.bookings)
        .where(eq(schema.bookings.userId, user.id))
        .orderBy(desc(schema.bookings.id));
      const listingRows = await ctx.db.select().from(schema.listings);
      const companyRows = await ctx.db.select().from(schema.companies);
      const listingById = new Map(listingRows.map((l) => [l.id, l]));
      const companyById = new Map(companyRows.map((c) => [c.id, c]));
      const orderRows = await ctx.db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.userId, user.id))
        .orderBy(desc(schema.orders.id));
      const orderItemRows = await ctx.db.select().from(schema.orderItems);
      return {
        bookings: bookingRows.flatMap((b) => {
          const listing = listingById.get(b.listingId);
          if (!listing) return [];
          const company =
            listing.companyId == null
              ? undefined
              : companyById.get(listing.companyId);
          return [
            {
              id: b.id,
              listingId: listing.id,
              title: listing.title,
              companyName: company?.name ?? "",
              imageKey: listing.imageKey,
              eventDate: b.eventDate,
              startTime: b.startTime,
              guests: b.guests,
              status: b.status,
            },
          ];
        }),
        orders: orderRows.map((o) => ({
          id: o.id,
          subtotalCents: o.subtotalCents,
          feeCents: o.feeCents,
          totalCents: o.totalCents,
          paymentMethod: o.paymentMethod,
          createdAt: iso(o.createdAt) as string,
          items: orderItemRows
            .filter((i) => i.orderId === o.id)
            .map((i) => ({
              title: i.title,
              qty: i.qty,
              unitPriceCents: i.unitPriceCents,
              eventDate: i.eventDate,
            })),
        })),
      };
    },
  },

  cancelBooking: {
    schema: z.object({ id: z.number().int().positive() }),
    handler: async (args, ctx): Promise<{ ok: true }> => {
      const user = requireAuth(ctx);
      const updated = await ctx.db
        .update(schema.bookings)
        .set({ status: "cancelado" })
        .where(
          and(
            eq(schema.bookings.id, args.id),
            eq(schema.bookings.userId, user.id),
          ),
        )
        .returning({ id: schema.bookings.id });
      if (updated.length === 0) throw notFound("Agendamento não encontrado.");
      return { ok: true };
    },
  },

  getConversations: {
    schema: emptyObj,
    handler: async (_args, ctx) => {
      const user = requireAuth(ctx);
      const convRows = await ctx.db
        .select()
        .from(schema.conversations)
        .where(eq(schema.conversations.userId, user.id))
        .orderBy(desc(schema.conversations.id));
      const companyRows = await ctx.db.select().from(schema.companies);
      const listingRows = await ctx.db.select().from(schema.listings);
      const messageRows = await ctx.db
        .select()
        .from(schema.messages)
        .orderBy(desc(schema.messages.id));
      const companyById = new Map(companyRows.map((c) => [c.id, c]));
      const listingById = new Map(listingRows.map((l) => [l.id, l]));
      const lastByConv = new Map<number, (typeof messageRows)[number]>();
      for (const m of messageRows) {
        if (!lastByConv.has(m.conversationId)) lastByConv.set(m.conversationId, m);
      }
      return {
        conversations: convRows.map((c) => {
          const last = lastByConv.get(c.id);
          const listing = c.listingId ? listingById.get(c.listingId) : undefined;
          return {
            id: c.id,
            companyId: c.companyId,
            companyName: companyById.get(c.companyId)?.name ?? "Empresa",
            listingTitle: listing?.title ?? null,
            lastMessage: last?.content ?? null,
            lastAt: last ? iso(last.createdAt) : null,
          };
        }),
      };
    },
  },

  startConversation: {
    schema: z.object({
      companyId: z.number().int().positive(),
      listingId: z.number().int().positive().optional(),
    }),
    handler: async (args, ctx) => {
      const user = requireAuth(ctx);
      const companyRows = await ctx.db
        .select()
        .from(schema.companies)
        .where(eq(schema.companies.id, args.companyId))
        .limit(1);
      const company = companyRows[0];
      if (!company) throw notFound("Empresa não encontrada.");
      const existing = await ctx.db
        .select()
        .from(schema.conversations)
        .where(
          and(
            eq(schema.conversations.userId, user.id),
            eq(schema.conversations.companyId, args.companyId),
          ),
        );
      const match = existing.find(
        (c) => (c.listingId ?? null) === (args.listingId ?? null),
      );
      if (match) return { conversationId: match.id };
      const result = await ctx.db
        .insert(schema.conversations)
        .values({
          userId: user.id,
          companyId: args.companyId,
          listingId: args.listingId ?? null,
        })
        .returning({ id: schema.conversations.id });
      const row = result[0];
      if (!row) throw new ApiError(500, "startConversation: insert falhou");
      // Greeting sent on behalf of the company: sender_id is the company
      // owner's profile id (app companies always have one). booking_id
      // carries the user's booking for this listing when one exists.
      await ctx.db.insert(schema.messages).values({
        conversationId: row.id,
        senderId: company.ownerId ?? user.id,
        content: `Olá! Aqui é da ${company.name}. Como posso ajudar com o seu evento?`,
        bookingId: await bookingIdForChat(ctx.db, user.id, args.listingId ?? null),
      });
      return { conversationId: row.id };
    },
  },

  getMessages: {
    schema: z.object({ conversationId: z.number().int().positive() }),
    handler: async (args, ctx) => {
      const user = requireAuth(ctx);
      await getOwnedConversation(ctx.db, args.conversationId, user.id);
      const rows = await ctx.db
        .select()
        .from(schema.messages)
        .where(eq(schema.messages.conversationId, args.conversationId))
        .orderBy(asc(schema.messages.id));
      return {
        // Live columns are sender_id/content; "eu" is the caller's own
        // messages, "empresa" is anything sent by the company owner.
        messages: rows.map((m) => ({
          id: m.id,
          sender: (m.senderId === user.id ? "eu" : "empresa") as "eu" | "empresa",
          text: m.content,
          createdAt: iso(m.createdAt) as string,
        })),
      };
    },
  },

  sendMessage: {
    schema: z.object({
      conversationId: z.number().int().positive(),
      text: z.string().trim().min(1).max(1000),
    }),
    handler: async (args, ctx): Promise<{ ok: true }> => {
      const user = requireAuth(ctx);
      const conv = await getOwnedConversation(ctx.db, args.conversationId, user.id);
      const bookingId = await bookingIdForChat(ctx.db, user.id, conv.listingId);
      await ctx.db.insert(schema.messages).values({
        conversationId: args.conversationId,
        senderId: user.id,
        content: args.text,
        bookingId,
      });
      const all = await ctx.db
        .select()
        .from(schema.messages)
        .where(eq(schema.messages.conversationId, args.conversationId));
      const companyCount = all.filter((m) => m.senderId !== user.id).length;
      const reply =
        COMPANY_REPLIES[(companyCount - 1 + COMPANY_REPLIES.length) % COMPANY_REPLIES.length] ??
        COMPANY_REPLIES[0]!;
      const companyRows = await ctx.db
        .select()
        .from(schema.companies)
        .where(eq(schema.companies.id, conv.companyId))
        .limit(1);
      await ctx.db.insert(schema.messages).values({
        conversationId: args.conversationId,
        // Auto-reply on behalf of the company: sender is its owner.
        senderId: companyRows[0]?.ownerId ?? user.id,
        content: reply,
        bookingId,
      });
      return { ok: true };
    },
  },

  registerUser: {
    // Contract (Auth builder): { name, email, supabaseUserId } — NO password.
    // Supabase Auth already sent the OTP; this action NEVER issues its own
    // code or email. Two accepted call shapes:
    // (a) authenticated (JWT present): authUser.id must equal supabaseUserId;
    // (b) unauthenticated, straight after signUp — Supabase returns NO
    //     session until the email is verified, so the client cannot send a
    //     JWT yet. Then the service-role admin lookup must confirm that a
    //     Supabase Auth user with this id AND this email exists; otherwise
    //     401. (The uuid is unguessable, and the email must match Auth.)
    schema: z.object({
      name: z.string().trim().min(2).max(80),
      email: z
        .string()
        .trim()
        .email("Informe um e-mail válido.")
        .max(120)
        .transform((s) => s.toLowerCase()),
      supabaseUserId: z.string().trim().min(1).max(200),
    }),
    handler: async (args, ctx) => {
      if (ctx.authUser) {
        if (ctx.authUser.id !== args.supabaseUserId) {
          throw new Response(
            JSON.stringify({ error: "Usuário não corresponde à sessão." }),
            { status: 403, headers: { "Content-Type": "application/json" } },
          );
        }
      } else {
        const { data, error } = await getSupabaseAdmin().auth.admin.getUserById(
          args.supabaseUserId,
        );
        if (
          error ||
          !data.user ||
          (data.user.email ?? "").toLowerCase() !== args.email
        ) {
          throw new Response(
            JSON.stringify({ error: "Não autenticado. Faça login para continuar." }),
            { status: 401, headers: { "Content-Type": "application/json" } },
          );
        }
      }
      const row = await upsertProfileFromAuth(ctx.db, {
        id: args.supabaseUserId,
        email: args.email,
        name: args.name,
        emailVerifiedAt: ctx.authUser?.emailVerified ? Date.now() : null,
      });
      return { user: toUserOut(row) };
    },
  },

  login: {
    // Server-side Supabase sign-in. Returns { user, session } — the session
    // keeps Supabase's own keys (access_token / refresh_token). Tokens are
    // never logged. On success the app profile row is created/updated.
    schema: z.object({
      email: z
        .string()
        .trim()
        .email("Informe um e-mail válido.")
        .max(120)
        .transform((s) => s.toLowerCase()),
      password: z.string().min(1).max(72),
    }),
    handler: async (args, ctx) => {
      const { data, error } = await getSupabaseAnon().auth.signInWithPassword({
        email: args.email,
        password: args.password,
      });
      if (error || !data.user || !data.session) {
        throw new ApiError(401, "E-mail ou senha incorretos.");
      }
      const verifiedAt = data.user.email_confirmed_at
        ? new Date(data.user.email_confirmed_at).getTime()
        : null;
      const metaName = (
        data.user.user_metadata?.["name"] as string | undefined
      )?.trim();
      const row = await upsertProfileFromAuth(ctx.db, {
        id: data.user.id,
        email: data.user.email ?? args.email,
        name: metaName || null,
        emailVerifiedAt: verifiedAt,
      });
      return { user: toUserOut(row), session: data.session };
    },
  },

  verifyEmail: {
    // { email, code } — verified via Supabase Auth OTP (type 'signup').
    // 5 failed attempts per email per hour (email_otp_attempts) -> 429.
    // The code is NEVER returned or logged. On success returns the session
    // when Supabase returns one.
    schema: z.object({
      email: z
        .string()
        .trim()
        .email("Informe um e-mail válido.")
        .max(120)
        .transform((s) => s.toLowerCase()),
      code: z
        .string()
        .trim()
        .regex(/^\d{6}$/, "O código tem 6 dígitos."),
    }),
    handler: async (args, ctx) => {
      const email = args.email;
      const now = Date.now();
      const otp = await getOrCreateOtpRow(ctx.db, email);
      let attempts = otp.attempts;
      if (
        otp.windowStartedAt == null ||
        now - otp.windowStartedAt > OTP_WINDOW_MS
      ) {
        await ctx.db
          .update(schema.emailOtpAttempts)
          .set({ attempts: 0, windowStartedAt: now })
          .where(eq(schema.emailOtpAttempts.email, email));
        attempts = 0;
      }
      if (attempts >= OTP_MAX_ATTEMPTS) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil(
            ((otp.windowStartedAt ?? now) + OTP_WINDOW_MS - now) / 1000,
          ),
        );
        throw rateLimited(
          "Você tentou muitas vezes. Peça um novo código para continuar.",
          { retryAfterSeconds },
        );
      }
      const { data, error } = await getSupabaseAnon().auth.verifyOtp({
        email,
        token: args.code,
        type: "signup",
      });
      if (error || !data.user) {
        const next = attempts + 1;
        await ctx.db
          .update(schema.emailOtpAttempts)
          .set({ attempts: next })
          .where(eq(schema.emailOtpAttempts.email, email));
        throw new ApiError(
          400,
          next >= OTP_MAX_ATTEMPTS
            ? "Código incorreto. Você atingiu o limite de tentativas — peça um novo código."
            : "Código incorreto ou expirado.",
        );
      }
      await ctx.db
        .update(schema.emailOtpAttempts)
        .set({ attempts: 0 })
        .where(eq(schema.emailOtpAttempts.email, email));
      const row = await upsertProfileFromAuth(ctx.db, {
        id: data.user.id,
        email: data.user.email ?? email,
        name: null,
        emailVerifiedAt: Date.now(),
      });
      return { user: toUserOut(row), session: data.session ?? null };
    },
  },

  resendVerificationCode: {
    // { email } — 60 s cooldown per email (email_otp_attempts.last_sent_at).
    // 429 with retryAfterSeconds when too soon. Never returns a code.
    schema: z.object({
      email: z
        .string()
        .trim()
        .email("Informe um e-mail válido.")
        .max(120)
        .transform((s) => s.toLowerCase()),
    }),
    handler: async (args, ctx) => {
      const email = args.email;
      const now = Date.now();
      const otp = await getOrCreateOtpRow(ctx.db, email);
      if (
        otp.lastSentAt != null &&
        now - otp.lastSentAt < VERIFICATION_RESEND_COOLDOWN_MS
      ) {
        const retryAfterSeconds = Math.ceil(
          (VERIFICATION_RESEND_COOLDOWN_MS - (now - otp.lastSentAt)) / 1000,
        );
        throw rateLimited(
          `Aguarde ${retryAfterSeconds} ${retryAfterSeconds === 1 ? "segundo" : "segundos"} para pedir um novo código.`,
          { retryAfterSeconds },
        );
      }
      const { error } = await getSupabaseAnon().auth.resend({
        type: "signup",
        email,
      });
      if (error) throw new ApiError(400, error.message);
      await ctx.db
        .update(schema.emailOtpAttempts)
        .set({ lastSentAt: now })
        .where(eq(schema.emailOtpAttempts.email, email));
      // The client reads retryAfterSeconds from the success body for its
      // own 60 s resend cooldown.
      return { ok: true, retryAfterSeconds: 60 };
    },
  },

  getCurrentUser: {
    schema: emptyObj,
    handler: async (_args, ctx) => {
      if (!ctx.authUser) return { user: null };
      const row = await getUserRow(ctx.db, ctx.authUser.id);
      return { user: row ? toUserOut(row) : null };
    },
  },

  logout: {
    // No-op server-side (Supabase JWTs are stateless); the client discards
    // its session. Called with {}.
    schema: emptyObj,
    handler: async (): Promise<{ ok: true }> => ({ ok: true }),
  },

  getListingReviews: {
    schema: z.object({ listingId: z.number().int().positive() }),
    handler: async (args, ctx) => {
      const rows = await ctx.db
        .select()
        .from(schema.reviews)
        .where(eq(schema.reviews.listingId, args.listingId))
        .orderBy(desc(schema.reviews.id));
      const count = rows.length;
      const average =
        count > 0
          ? Math.round((rows.reduce((s, r) => s + r.rating, 0) / count) * 10) / 10
          : 0;
      return {
        average,
        count,
        reviews: rows.map((r) => ({
          id: r.id,
          authorName: r.authorName,
          rating: r.rating,
          comment: r.comment,
          createdAt: iso(r.createdAt) as string,
        })),
      };
    },
  },

  addReview: {
    schema: z.object({
      listingId: z.number().int().positive(),
      authorName: z.string().trim().min(2).max(60),
      rating: z.number().int().min(1).max(5),
      comment: z.string().trim().min(3).max(600),
    }),
    handler: async (args, ctx) => {
      // Public, as in the prototype (author name is free text). Existence
      // check added: the prototype inserted orphan reviews for bad ids.
      await getListingOr404(ctx.db, args.listingId);
      // Live booking_id/user_id are nullable after the migration relaxes
      // them: reviews are public, so the reviewer may be anonymous and
      // may have no booking. Write the real values when available.
      const bookingId = ctx.authUser
        ? await bookingIdForChat(ctx.db, ctx.authUser.id, args.listingId)
        : null;
      const result = await ctx.db
        .insert(schema.reviews)
        .values({
          listingId: args.listingId,
          bookingId,
          userId: ctx.authUser?.id ?? null,
          authorName: args.authorName,
          rating: args.rating,
          comment: args.comment,
        })
        .returning({ id: schema.reviews.id });
      const row = result[0];
      if (!row) throw new ApiError(500, "addReview: insert falhou");
      return { id: row.id };
    },
  },

  getFavorites: {
    schema: emptyObj,
    handler: async (_args, ctx) => {
      const user = requireAuth(ctx);
      const rows = await ctx.db
        .select()
        .from(schema.favorites)
        .where(eq(schema.favorites.userId, user.id))
        .orderBy(desc(schema.favorites.id));
      return { listingIds: rows.map((r) => r.listingId) };
    },
  },

  toggleFavorite: {
    schema: z.object({ listingId: z.number().int().positive() }),
    handler: async (args, ctx) => {
      const user = requireAuth(ctx);
      await getListingOr404(ctx.db, args.listingId);
      const existing = await ctx.db
        .select()
        .from(schema.favorites)
        .where(
          and(
            eq(schema.favorites.userId, user.id),
            eq(schema.favorites.listingId, args.listingId),
          ),
        )
        .limit(1);
      if (existing.length > 0) {
        await ctx.db
          .delete(schema.favorites)
          .where(
            and(
              eq(schema.favorites.userId, user.id),
              eq(schema.favorites.listingId, args.listingId),
            ),
          );
        return { favorite: false };
      }
      await ctx.db.insert(schema.favorites).values({
        userId: user.id,
        listingId: args.listingId,
      });
      return { favorite: true };
    },
  },

  getAvailability: {
    schema: z.object({ listingId: z.number().int().positive() }),
    handler: async (args, ctx) => {
      const bookingRows = await ctx.db
        .select()
        .from(schema.bookings)
        .where(
          and(
            eq(schema.bookings.listingId, args.listingId),
            eq(schema.bookings.status, "confirmado"),
          ),
        );
      const blockedRows = await ctx.db
        .select()
        .from(schema.blockedDates)
        .where(eq(schema.blockedDates.listingId, args.listingId));
      return {
        bookedDates: [...new Set(bookingRows.map((b) => b.eventDate))].sort(),
        blockedDates: [...new Set(blockedRows.map((b) => b.date))].sort(),
      };
    },
  },

  setBlockedDate: {
    schema: z.object({
      listingId: z.number().int().positive(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      blocked: z.boolean(),
    }),
    handler: async (args, ctx): Promise<{ ok: true }> => {
      const user = requireAuth(ctx);
      const listing = await getListingOr404(ctx.db, args.listingId);
      // Only the company owner may block/unblock its listing's dates.
      // A listing with no company (pre-existing rows) has no owner.
      if (listing.companyId == null) throw notFound("Anúncio não encontrado.");
      await getOwnedCompany(ctx.db, listing.companyId, user.id);
      if (args.blocked) {
        const existing = await ctx.db
          .select()
          .from(schema.blockedDates)
          .where(
            and(
              eq(schema.blockedDates.listingId, args.listingId),
              eq(schema.blockedDates.date, args.date),
            ),
          )
          .limit(1);
        if (existing.length === 0) {
          await ctx.db.insert(schema.blockedDates).values({
            listingId: args.listingId,
            date: args.date,
          });
        }
      } else {
        await ctx.db
          .delete(schema.blockedDates)
          .where(
            and(
              eq(schema.blockedDates.listingId, args.listingId),
              eq(schema.blockedDates.date, args.date),
            ),
          );
      }
      return { ok: true };
    },
  },

  getCompanyProfile: {
    schema: z.object({ companyId: z.number().int().positive() }),
    handler: async (args, ctx) => {
      const companyRows = await ctx.db
        .select()
        .from(schema.companies)
        .where(eq(schema.companies.id, args.companyId))
        .limit(1);
      const company = companyRows[0];
      if (!company) return { company: null, listings: [], reviews: [] };
      const catalog = await loadCatalog(ctx.db);
      const listings = catalog.listings.filter((l) => l.companyId === args.companyId);
      const listingIds = new Set(listings.map((l) => l.id));
      const titleById = new Map(listings.map((l) => [l.id, l.title]));
      const reviewRows = await ctx.db
        .select()
        .from(schema.reviews)
        .orderBy(desc(schema.reviews.id));
      return {
        company: catalog.companies.find((c) => c.id === args.companyId) ?? null,
        listings,
        reviews: reviewRows
          .filter((r) => listingIds.has(r.listingId))
          .slice(0, 30)
          .map((r) => ({
            id: r.id,
            authorName: r.authorName,
            rating: r.rating,
            comment: r.comment,
            createdAt: iso(r.createdAt) as string,
            listingTitle: titleById.get(r.listingId) ?? "",
          })),
      };
    },
  },
};

/* ------------------------------------------------------------------ */
/* Auth helpers (used by registerUser / login / verifyEmail)           */
/* ------------------------------------------------------------------ */

type OtpRow = typeof schema.emailOtpAttempts.$inferSelect;

async function getOrCreateOtpRow(db: Db, email: string): Promise<OtpRow> {
  await db
    .insert(schema.emailOtpAttempts)
    .values({ email, attempts: 0, windowStartedAt: Date.now() })
    .onConflictDoNothing();
  const rows = await db
    .select()
    .from(schema.emailOtpAttempts)
    .where(eq(schema.emailOtpAttempts.email, email))
    .limit(1);
  const row = rows[0];
  if (!row) throw new ApiError(500, "email_otp_attempts: linha não criada");
  return row;
}

/**
 * Create or update the app profile row for a Supabase Auth user.
 * Merge rule for the pre-existing `profiles` table: if a row already
 * exists with the same email but a different id, it is RE-KEYED to the
 * Supabase Auth id — the row itself (and its cnpj / stripe columns,
 * which Drizzle never touches) is preserved, never deleted. See
 * SCHEMA_NOTES.md.
 *
 * LIMIT: the 2026-09-29 row has NO email (the live table has no email
 * column until this migration adds it), so the by-email merge cannot
 * find it — it stays untouched and a new row is created on first
 * sign-in. That is safe; Geanluca still decides its fate.
 * `role` is never overwritten here: a re-keyed supplier keeps
 * 'fornecedor' (read as 'empresa' by mapRole).
 */
async function upsertProfileFromAuth(
  db: Db,
  input: {
    id: string;
    email: string;
    name?: string | null;
    emailVerifiedAt?: number | null;
  },
): Promise<UserRow> {
  const byId = await getUserRow(db, input.id);
  if (byId) {
    const updated = await db
      .update(schema.profiles)
      .set({
        fullName: input.name ?? byId.fullName,
        email: input.email,
        emailVerifiedAt: input.emailVerifiedAt ?? byId.emailVerifiedAt,
      })
      .where(eq(schema.profiles.id, input.id))
      .returning();
    return updated[0] ?? byId;
  }
  const byEmailRows = await db
    .select()
    .from(schema.profiles)
    .where(eq(schema.profiles.email, input.email))
    .limit(1);
  const byEmail = byEmailRows[0];
  if (byEmail) {
    const updated = await db
      .update(schema.profiles)
      .set({
        id: input.id,
        fullName: input.name ?? byEmail.fullName,
        emailVerifiedAt: input.emailVerifiedAt ?? byEmail.emailVerifiedAt,
      })
      .where(eq(schema.profiles.id, byEmail.id))
      .returning();
    return updated[0] ?? byEmail;
  }
  const inserted = await db
    .insert(schema.profiles)
    .values({
      id: input.id,
      email: input.email,
      fullName: input.name ?? input.email.split("@")[0] ?? "Usuário",
      role: "cliente",
      emailVerifiedAt: input.emailVerifiedAt ?? null,
    })
    .returning();
  const row = inserted[0];
  if (!row) throw new ApiError(500, "upsertProfile: insert falhou");
  return row;
}

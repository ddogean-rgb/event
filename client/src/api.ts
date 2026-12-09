// Cliente HTTP das ações do backend do "event".
//
// O backend expõe um único endpoint POST `${VITE_API_URL}/actions` que
// recebe `{ action, args }` e devolve o JSON da resposta (ou um erro com
// `message`). É o mesmo formato que o protótipo usava via
// `createActionClient` do SDK — aqui implementado com `fetch`, sem nenhuma
// dependência do Hatch.
//
// Autenticação: quando existe uma sessão Supabase, o access token vai no
// header `Authorization: Bearer <token>` (a sessão é lida do cliente em
// ./lib/supabase, criado pelo módulo de Auth). Sem sessão, a chamada segue
// sem o header (ações públicas como getCatalog não exigem login).

import { supabase } from "./lib/supabase";

function extractMessage(data: unknown): string | null {
  if (data == null || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (typeof d.message === "string" && d.message) return d.message;
  if (typeof d.error === "string" && d.error) return d.error;
  const err = d.error;
  if (err != null && typeof err === "object") {
    const m = (err as Record<string, unknown>).message;
    if (typeof m === "string" && m) return m;
  }
  return null;
}

export async function callAction<T = any>(
  action: string,
  args?: unknown,
): Promise<T> {
  const base = import.meta.env.VITE_API_URL ?? "/api";
  let token: string | undefined;
  try {
    const { data } = await supabase.auth.getSession();
    token = data.session?.access_token ?? undefined;
  } catch {
    // Sem sessão (ou Supabase indisponível): segue sem Authorization.
  }
  const res = await fetch(`${base}/actions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ action, args: args ?? {} }),
  });
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(
      extractMessage(data) ?? `Falha na ação ${action} (${res.status}).`,
    );
  }
  return data as T;
}

// ---------------------------------------------------------------------------
// Tipos das respostas (mesmo formato do protótipo)
// ---------------------------------------------------------------------------

export type PlanKey = "semestral" | "anual";
export type CompanyPlan = "none" | PlanKey;
export type ListingKind = "aluguel" | "servico" | "venda";
export type PaymentMethod = "pix" | "cartao";

export interface Company {
  id: number;
  name: string;
  category: string;
  city: string;
  neighborhood: string | null;
  verified: boolean;
  cancellationPolicy: string;
  description: string;
  rating: number;
  reviewsCount: number;
  memberSince: string;
  plan: CompanyPlan;
  planExpiresAt: string | null;
  hasActivePlan: boolean;
}

export interface Listing {
  id: number;
  companyId: number;
  companyName: string;
  companyRating: number;
  companyReviews: number;
  companyVerified: boolean;
  companyPlan: CompanyPlan;
  companyHasActivePlan: boolean;
  companyPlanExpiresAt: string | null;
  title: string;
  category: string;
  kind: ListingKind;
  priceCents: number;
  unit: string;
  city: string;
  neighborhood: string | null;
  lat: number | null;
  lng: number | null;
  imageKey: string | null;
  gallery: string[];
  cancellationPolicy: string;
  description: string;
  occasions: string[];
  featured: boolean;
  rating: number;
  reviewsCount: number;
}

export interface Review {
  id: number;
  authorName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface CartItem {
  id: number;
  listingId: number;
  title: string;
  companyName: string;
  companyId: number;
  companyPlan: CompanyPlan;
  companyHasActivePlan: boolean;
  kind: ListingKind;
  unit: string;
  unitPriceCents: number;
  qty: number;
  eventDate: string | null;
  imageKey: string | null;
}

export interface Totals {
  subtotalCents: number;
  exemptSubtotalCents: number;
  taxableSubtotalCents: number;
  feeCents: number;
  totalCents: number;
}

export interface CatalogResponse {
  companies: Company[];
  listings: Listing[];
}

export interface CartResponse {
  items: CartItem[];
  totals: Totals;
}

export interface Booking {
  id: number;
  listingId: number;
  title: string;
  companyName: string;
  imageKey: string | null;
  eventDate: string;
  startTime: string;
  guests: number;
  status: string;
}

export interface OrderItem {
  title: string;
  qty: number;
  unitPriceCents: number;
  eventDate: string | null;
}

export interface Order {
  id: number;
  subtotalCents: number;
  feeCents: number;
  totalCents: number;
  paymentMethod: string;
  createdAt: string;
  items: OrderItem[];
}

export interface MyAreaResponse {
  bookings: Booking[];
  orders: Order[];
}

export interface Conversation {
  id: number;
  companyId: number;
  companyName: string;
  listingTitle: string | null;
  lastMessage: string | null;
  lastAt: string | null;
}

export interface Message {
  id: number;
  sender: "eu" | "empresa";
  text: string;
  createdAt: string;
}

export interface CompanyProfileResponse {
  company: Company | null;
  listings: Listing[];
  reviews: Array<Review & { listingTitle: string }>;
}

export interface ListingReviewsResponse {
  average: number;
  count: number;
  reviews: Review[];
}

export interface AvailabilityResponse {
  bookedDates: string[];
  blockedDates: string[];
}

export interface Plan {
  key: PlanKey;
  label: string;
  months: number;
  priceCents: number;
  monthlyCents: number;
}

export interface PlansResponse {
  plans: Plan[];
}

export interface Subscription {
  id: number;
  companyId: number;
  companyName: string;
  plan: PlanKey;
  priceCents: number;
  paymentMethod: string;
  startsAt: string;
  expiresAt: string;
  createdAt: string;
}

export interface SubscriptionsResponse {
  subscriptions: Subscription[];
}

export interface UserOut {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  accountType: "cliente" | "empresa";
  emailVerified: boolean;
  emailVerifiedAt: string | null;
}

// Sessão devolvida pelas ações de auth (o backend pode usar snake_case ou
// camelCase; o módulo de Auth aceita os dois).
export interface BackendSessionTokens {
  access_token?: string;
  refresh_token?: string;
  accessToken?: string;
  refreshToken?: string;
}

export interface AuthResult {
  user: UserOut | null;
  session?: BackendSessionTokens | null;
  // Formato do protótipo (o token de sessão antigo não é mais usado).
  token?: string;
  verificationExpiresAt?: string | null;
}

// ---------------------------------------------------------------------------
// API: as 31 ações do protótipo, com os mesmos nomes e argumentos.
// As ações de auth (registerUser/login/resendVerificationEmail/
// getCurrentUser/logout) são usadas pelo módulo de Auth (lib/auth.tsx); a
// tela usa useAuth() e nunca chama essas ações diretamente. A verificação
// de e-mail é por LINK (não há ação verifyEmail: o link de confirmação do
// Supabase estabelece a sessão direto no cliente).
// ---------------------------------------------------------------------------

export type EmptyArgs = Record<string, never>;

export interface Api {
  getCatalog(args: EmptyArgs): Promise<CatalogResponse>;
  registerCompany(args: {
    name: string;
    category: string;
    city: string;
    neighborhood?: string;
    cancellationPolicy?: string;
    description: string;
  }): Promise<{ id: number }>;
  createListing(args: {
    companyId: number;
    title: string;
    category: string;
    kind: ListingKind;
    priceReais: number;
    unit: string;
    city: string;
    neighborhood?: string;
    cancellationPolicy?: string;
    description: string;
    occasions: string[];
  }): Promise<{ id: number }>;
  getCart(args: EmptyArgs): Promise<CartResponse>;
  addToCart(args: {
    listingId: number;
    qty?: number;
    eventDate?: string;
  }): Promise<{ id: number }>;
  setCartQty(args: { id: number; qty: number }): Promise<{ ok: true }>;
  removeCartItem(args: { id: number }): Promise<{ ok: true }>;
  checkout(args: {
    paymentMethod: PaymentMethod;
    eventDate?: string;
    startTime?: string;
    guests?: number;
  }): Promise<{ orderId: number; totals: Totals; bookingsCreated: number }>;
  getPlans(args: EmptyArgs): Promise<PlansResponse>;
  subscribeToPlan(args: {
    companyId: number;
    plan: PlanKey;
    paymentMethod: PaymentMethod;
  }): Promise<{
    subscriptionId: number;
    companyId: number;
    companyName: string;
    plan: PlanKey;
    priceCents: number;
    startsAt: string;
    expiresAt: string;
  }>;
  getSubscriptions(args: EmptyArgs): Promise<SubscriptionsResponse>;
  getMyArea(args: EmptyArgs): Promise<MyAreaResponse>;
  cancelBooking(args: { id: number }): Promise<{ ok: true }>;
  getConversations(args: EmptyArgs): Promise<{
    conversations: Conversation[];
  }>;
  startConversation(args: {
    companyId: number;
    listingId?: number;
  }): Promise<{ conversationId: number }>;
  getMessages(args: { conversationId: number }): Promise<{
    messages: Message[];
  }>;
  sendMessage(args: {
    conversationId: number;
    text: string;
  }): Promise<{ ok: true }>;
  registerUser(args: {
    name: string;
    email: string;
    phone?: string;
    password?: string;
    accountType?: "cliente" | "empresa";
    supabaseUserId?: string;
  }): Promise<AuthResult>;
  login(args: { email: string; password: string }): Promise<AuthResult>;
  resendVerificationEmail(args: {
    email: string;
  }): Promise<{ retryAfterSeconds?: number }>;
  getCurrentUser(args: { token: string }): Promise<{ user: UserOut | null }>;
  logout(args: EmptyArgs): Promise<{ ok: true }>;
  getListingReviews(args: {
    listingId: number;
  }): Promise<ListingReviewsResponse>;
  addReview(args: {
    listingId: number;
    authorName: string;
    rating: number;
    comment: string;
  }): Promise<{ id: number }>;
  getFavorites(args: EmptyArgs): Promise<{ listingIds: number[] }>;
  toggleFavorite(args: { listingId: number }): Promise<{ favorite: boolean }>;
  getAvailability(args: {
    listingId: number;
  }): Promise<AvailabilityResponse>;
  setBlockedDate(args: {
    listingId: number;
    date: string;
    blocked: boolean;
  }): Promise<{ ok: true }>;
  getCompanyProfile(args: {
    companyId: number;
  }): Promise<CompanyProfileResponse>;
}

export const api: Api = {
  getCatalog: (args) => callAction("getCatalog", args),
  registerCompany: (args) => callAction("registerCompany", args),
  createListing: (args) => callAction("createListing", args),
  getCart: (args) => callAction("getCart", args),
  addToCart: (args) => callAction("addToCart", args),
  setCartQty: (args) => callAction("setCartQty", args),
  removeCartItem: (args) => callAction("removeCartItem", args),
  checkout: (args) => callAction("checkout", args),
  getPlans: (args) => callAction("getPlans", args),
  subscribeToPlan: (args) => callAction("subscribeToPlan", args),
  getSubscriptions: (args) => callAction("getSubscriptions", args),
  getMyArea: (args) => callAction("getMyArea", args),
  cancelBooking: (args) => callAction("cancelBooking", args),
  getConversations: (args) => callAction("getConversations", args),
  startConversation: (args) => callAction("startConversation", args),
  getMessages: (args) => callAction("getMessages", args),
  sendMessage: (args) => callAction("sendMessage", args),
  registerUser: (args) => callAction("registerUser", args),
  login: (args) => callAction("login", args),
  resendVerificationEmail: (args) => callAction("resendVerificationEmail", args),
  getCurrentUser: (args) => callAction("getCurrentUser", args),
  logout: (args) => callAction("logout", args),
  getListingReviews: (args) => callAction("getListingReviews", args),
  addReview: (args) => callAction("addReview", args),
  getFavorites: (args) => callAction("getFavorites", args),
  toggleFavorite: (args) => callAction("toggleFavorite", args),
  getAvailability: (args) => callAction("getAvailability", args),
  setBlockedDate: (args) => callAction("setBlockedDate", args),
  getCompanyProfile: (args) => callAction("getCompanyProfile", args),
};

// Conveniência para o código que (como no protótipo) tipava respostas via
// `ApiResponse<typeof api, "getCatalog">`.
export type ApiResponse<T, K extends keyof T> =
  T[K] extends (...args: any[]) => Promise<infer R> ? R : never;

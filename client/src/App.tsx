import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "./lib/auth";
import { api, type ApiResponse } from "./api";

import salaoImg from "./assets/salao.jpg";
import salao2Img from "./assets/salao2.jpg";
import salao3Img from "./assets/salao3.webp";
import chacaraImg from "./assets/chacara.jpg";
import chacara2Img from "./assets/chacara2.jpg";
import chacara3Img from "./assets/chacara3.jpg";
import buffetImg from "./assets/buffet.jpg";
import buffet2Img from "./assets/buffet2.png";
import somImg from "./assets/som.webp";
import pulaPulaImg from "./assets/pula-pula.jpg";
import mesasImg from "./assets/mesas.jpg";
import decoracaoImg from "./assets/decoracao.jpg";
import decoracao2Img from "./assets/decoracao2.webp";
import caixaSomImg from "./assets/caixa-som.webp";
import mapaImg from "./assets/mapa-regiao.png";

// Atributos dos campos de formulário, antes gerados pelo macro
// `actionFields` do SDK do protótipo a partir dos esquemas zod do servidor.
// Os limites aqui são os mesmos da validação do servidor (nome 2–80, cidade
// 2–60, descrição 10–300/400, título 4–90, preço > 0, avaliação 2–60/3–600,
// senha 6–72, código de 6 dígitos, mensagem 1–1000, convidados 1–5000).
const FIELDS = {
  addReview: {
    authorName: { name: "authorName", minLength: 2, maxLength: 60, required: true },
    comment: { name: "comment", minLength: 3, maxLength: 600, required: true },
  },
  checkout: {
    guests: { name: "guests", type: "number", min: 1, max: 5000 },
  },
  login: {
    email: { name: "email", type: "email", required: true },
    password: { name: "password", type: "password", minLength: 1, maxLength: 72, required: true },
  },
  registerUser: {
    name: { name: "name", type: "text", minLength: 2, maxLength: 80, required: true },
    email: { name: "email", type: "email", maxLength: 120, required: true },
    password: { name: "password", type: "password", minLength: 6, maxLength: 72, required: true },
  },
  verifyEmail: {
    code: { name: "code", type: "text", pattern: "[0-9]{6}", minLength: 6, maxLength: 6, required: true },
  },
  sendMessage: {
    text: { name: "text", type: "text", minLength: 1, maxLength: 1000, required: true },
  },
  registerCompany: {
    name: { name: "name", minLength: 2, maxLength: 80, required: true },
    city: { name: "city", minLength: 2, maxLength: 60, required: true },
    neighborhood: { name: "neighborhood", maxLength: 60 },
    description: { name: "description", minLength: 10, maxLength: 300, required: true },
    cancellationPolicy: { name: "cancellationPolicy", maxLength: 500 },
  },
  createListing: {
    title: { name: "title", minLength: 4, maxLength: 90, required: true },
    priceReais: { name: "priceReais", min: 0, max: 1000000, step: "0.01" },
    city: { name: "city", minLength: 2, maxLength: 60, required: true },
    neighborhood: { name: "neighborhood", maxLength: 60 },
    description: { name: "description", minLength: 10, maxLength: 400, required: true },
    cancellationPolicy: { name: "cancellationPolicy", maxLength: 500 },
  },
};

const IMAGES: Record<string, string> = {
  salao: salaoImg,
  salao2: salao2Img,
  salao3: salao3Img,
  chacara: chacaraImg,
  chacara2: chacara2Img,
  chacara3: chacara3Img,
  buffet: buffetImg,
  buffet2: buffet2Img,
  som: somImg,
  "pula-pula": pulaPulaImg,
  mesas: mesasImg,
  decoracao: decoracaoImg,
  decoracao2: decoracao2Img,
  "caixa-som": caixaSomImg,
};

type Catalog = ApiResponse<typeof api, "getCatalog">;
type Listing = Catalog["listings"][number];
type CartData = ApiResponse<typeof api, "getCart">;
type MyArea = ApiResponse<typeof api, "getMyArea">;
type Conversations = ApiResponse<typeof api, "getConversations">;
type CompanyProfile = ApiResponse<typeof api, "getCompanyProfile">;
type ListingReviews = ApiResponse<typeof api, "getListingReviews">;
type Availability = ApiResponse<typeof api, "getAvailability">;
type PlansData = ApiResponse<typeof api, "getPlans">;
type SubscriptionsData = ApiResponse<typeof api, "getSubscriptions">;

const SERVICE_CATEGORIES = [
  { key: "espacos", label: "Espaços e locais" },
  { key: "buffet", label: "Buffet" },
  { key: "confeitaria", label: "Bolos e doces" },
  { key: "bebidas", label: "Bebidas e open bar" },
  { key: "equipamentos", label: "Equipamentos" },
  { key: "brinquedos", label: "Brinquedos e recreação" },
  { key: "decoracao", label: "Decoração" },
  { key: "fotografia", label: "Foto e vídeo" },
  { key: "musica", label: "Música e DJ" },
  { key: "beleza", label: "Beleza e vestuário" },
  { key: "cerimonial", label: "Cerimonial e assessoria" },
  { key: "flores", label: "Flores e buquês" },
  { key: "transporte", label: "Transporte" },
  { key: "apoio", label: "Segurança e apoio" },
] as const;

type ServiceCategory = (typeof SERVICE_CATEGORIES)[number]["key"];

const CATEGORIES: Array<{ key: string; label: string }> = [
  { key: "todos", label: "Tudo" },
  ...SERVICE_CATEGORIES.map((c) => ({ key: c.key as string, label: c.label })),
  { key: "venda", label: "Comprar equipamentos" },
];

const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(
  SERVICE_CATEGORIES.map((c) => [c.key, c.label]),
);

const CATEGORY_ICONS: Record<string, ReactNode> = {
  todos: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="2" />
      <rect x="13" y="4" width="7" height="7" rx="2" />
      <rect x="4" y="13" width="7" height="7" rx="2" />
      <rect x="13" y="13" width="7" height="7" rx="2" />
    </>
  ),
  espacos: (
    <>
      <path d="M4 11.5 12 4l8 7.5" />
      <path d="M6.5 9.8V20h11V9.8" />
      <path d="M10 20v-5h4v5" />
    </>
  ),
  buffet: (
    <>
      <path d="M4 16.5a8 8 0 0 1 16 0" />
      <path d="M2.5 20.5h19" />
      <path d="M12 8.5V7" />
      <circle cx="12" cy="5.6" r="1.1" />
    </>
  ),
  confeitaria: (
    <>
      <rect x="4.5" y="13" width="15" height="7.5" rx="1.5" />
      <path d="M4.5 16.8h15" />
      <path d="M12 13v-2.5" />
      <circle cx="12" cy="9" r="1.3" />
    </>
  ),
  bebidas: (
    <>
      <path d="M5 4h14l-7 8.5L5 4Z" />
      <path d="M12 12.5V20" />
      <path d="M8 20.5h8" />
    </>
  ),
  equipamentos: (
    <>
      <rect x="6" y="3" width="12" height="18" rx="2" />
      <circle cx="12" cy="14" r="3.4" />
      <circle cx="12" cy="6.8" r="1" />
    </>
  ),
  brinquedos: (
    <>
      <path d="M12 3a5.5 5.5 0 0 1 5.5 5.5c0 3.6-5.5 6.8-5.5 6.8S6.5 12.1 6.5 8.5A5.5 5.5 0 0 1 12 3Z" />
      <path d="M12 15.3 11 17.5h2L12 20" />
    </>
  ),
  decoracao: <path d="M12 3.5 13.8 9 19.5 12 13.8 15 12 20.5 10.2 15 4.5 12 10.2 9Z" />,
  fotografia: (
    <>
      <rect x="3" y="7" width="18" height="13" rx="2.5" />
      <circle cx="12" cy="13.5" r="3.4" />
      <path d="M8.5 7 10 4.5h4L15.5 7" />
    </>
  ),
  musica: (
    <>
      <path d="M9.5 18.5V7L19 5v11.5" />
      <circle cx="7" cy="18.5" r="2.5" />
      <circle cx="16.5" cy="16.5" r="2.5" />
    </>
  ),
  beleza: (
    <>
      <circle cx="6" cy="7" r="2.6" />
      <circle cx="6" cy="17" r="2.6" />
      <path d="M8.2 8.8 20 16.5" />
      <path d="M8.2 15.2 20 7.5" />
    </>
  ),
  cerimonial: (
    <>
      <rect x="6" y="4.5" width="12" height="17" rx="2" />
      <rect x="9.5" y="2.8" width="5" height="3.6" rx="1" />
      <path d="M9.5 12h5" />
      <path d="M9.5 15.8h5" />
    </>
  ),
  flores: (
    <>
      <path d="M12 12.5c-2.6 0-4.2-1.9-4.2-4.7 1.6.5 3.2 1 4.2-.6 1 1.6 2.6 1.1 4.2.6 0 2.8-1.6 4.7-4.2 4.7Z" />
      <path d="M12 12.5V21" />
      <path d="M12 17c-1.9.3-3.3-.6-4.2-2.2 1.9-.3 3.3.6 4.2 2.2Z" />
    </>
  ),
  transporte: (
    <>
      <path d="M5 16 6.3 10A2 2 0 0 1 8.2 8.5h7.6A2 2 0 0 1 17.7 10L19 16" />
      <rect x="3.5" y="16" width="17" height="4" rx="1" />
      <circle cx="7.5" cy="18" r="1" />
      <circle cx="16.5" cy="18" r="1" />
    </>
  ),
  apoio: (
    <>
      <path d="M12 3 5 5.7v5.5c0 4.5 2.9 7.6 7 9.3 4.1-1.7 7-4.8 7-9.3V5.7Z" />
      <path d="m9.2 11.6 2 2 3.6-3.8" />
    </>
  ),
  venda: (
    <>
      <path d="M20.6 13.4 11 3.4a2 2 0 0 0-1.4-.6H4a1 1 0 0 0-1 1v5.6a2 2 0 0 0 .6 1.4l10 10a2 2 0 0 0 2.8 0l4.2-4.2a2 2 0 0 0 0-2.8Z" />
      <circle cx="7.5" cy="7.5" r="1.3" />
    </>
  ),
};

const OCCASIONS = [
  { key: "casamento", label: "Casamento" },
  { key: "aniversario", label: "Aniversário" },
  { key: "infantil", label: "Festa infantil" },
  { key: "debutante", label: "15 anos" },
  { key: "formatura", label: "Formatura" },
  { key: "corporativo", label: "Corporativo" },
  { key: "cha-bebe", label: "Chá de bebê" },
  { key: "confraternizacao", label: "Confraternização" },
  { key: "religioso", label: "Batizado e religioso" },
] as const;

type OccasionKey = (typeof OCCASIONS)[number]["key"];

const OCCASION_LABEL: Record<string, string> = Object.fromEntries(
  OCCASIONS.map((o) => [o.key, o.label]),
);

// O usuário vem do Supabase Auth (lib/auth). `name` pode ser null (conta
// sem nome salvo); phone / accountType / emailVerifiedAt são campos extras
// opcionais que o provedor pode expor no futuro — a tela funciona sem eles
// (sem telefone, o tipo de conta aparece como "Conta cliente").
type CurrentUser = NonNullable<ReturnType<typeof useAuth>["user"]> & {
  phone?: string | null;
  accountType?: "cliente" | "empresa";
  emailVerifiedAt?: string | null;
};

// Nome para exibição: o nome da conta, ou o e-mail quando não há nome.
function displayName(user: { name: string | null; email: string }): string {
  return user.name?.trim() ? user.name : user.email;
}

// Mensagens de erro do Supabase Auth chegam em inglês; traduz as mais comuns
// para português. Mensagens do backend passam como estão.
function ptAuthError(e: unknown): string {
  const msg = e instanceof Error ? e.message : "Não foi possível completar a ação.";
  if (/invalid login credentials/i.test(msg)) return "E-mail ou senha incorretos.";
  if (/email not confirmed/i.test(msg))
    return "E-mail ainda não confirmado. Verifique o código enviado para o seu e-mail.";
  if (/user already registered/i.test(msg)) return "Já existe uma conta com este e-mail.";
  if (/password should be at least 6 characters/i.test(msg))
    return "A senha precisa ter pelo menos 6 caracteres.";
  if (/unable to validate email address/i.test(msg)) return "Informe um e-mail válido.";
  if (/token has expired or is invalid/i.test(msg) || /otp expired/i.test(msg))
    return "Código inválido ou expirado. Peça um novo código.";
  if (/for security purposes, you can only request this after/i.test(msg))
    return "Aguarde um pouco antes de tentar de novo.";
  if (/email rate limit exceeded/i.test(msg))
    return "Muitos e-mails enviados. Aguarde um pouco e tente de novo.";
  return msg;
}

const KIND_LABEL: Record<Listing["kind"], string> = {
  aluguel: "Aluguel",
  servico: "Serviço",
  venda: "À venda",
};

const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

function formatDate(iso: string): string {
  const [y = 1970, m = 1, d = 1] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(y, m - 1, d));
}

function todayStr(): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${mm}-${dd}`;
}

function Stars({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-sm">
      <span aria-hidden="true" style={{ color: "var(--text)" }}>★</span>
      <span className="font-semibold">{rating.toFixed(1).replace(".", ",")}</span>
    </span>
  );
}

function StarsRow({ rating, size = "text-base" }: { rating: number; size?: string }) {
  return (
    <span className={`inline-flex items-center gap-0.5 ${size}`} role="img" aria-label={`Nota ${rating} de 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} aria-hidden="true" style={{ color: i <= Math.round(rating) ? "var(--amber)" : "var(--border)" }}>
          ★
        </span>
      ))}
    </span>
  );
}

function VerifiedBadge() {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
      style={{ background: "var(--accent)", color: "var(--on-accent)" }}
    >
      <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m5 12.5 4.5 4.5L19 7.5" />
      </svg>
      Verificada
    </span>
  );
}

const PLAN_LABEL: Record<string, string> = {
  semestral: "Semestral",
  anual: "Anual",
};

function PlanBadge({ plan }: { plan: string }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
      style={{ background: "var(--text)", color: "var(--bg)" }}
    >
      Sem taxa · Plano {PLAN_LABEL[plan] ?? plan}
    </span>
  );
}

function NoFeeBadge() {
  return (
    <span
      className="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-bold"
      style={{ background: "var(--sand)", color: "var(--text)", border: "1px solid var(--accent)" }}
    >
      Sem taxa de serviço
    </span>
  );
}

function formatExpiry(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

function mapsSearchUrl(l: Listing): string {
  const q = encodeURIComponent(
    [l.companyName, l.neighborhood, l.city].filter(Boolean).join(", "),
  );
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}

const MONTH_NAMES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

function toISODate(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function addMonths(base: Date, n: number): Date {
  return new Date(base.getFullYear(), base.getMonth() + n, 1);
}

function monthMatrix(year: number, month: number): Array<Array<Date | null>> {
  const first = new Date(year, month, 1);
  const startOffset = first.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<Date | null> = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: Array<Array<Date | null>> = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

function AvailabilityCalendar({
  availability,
  selected,
  onSelect,
  months = 2,
}: {
  availability: Availability | undefined;
  selected?: string;
  onSelect?: (iso: string) => void;
  months?: number;
}) {
  const [offset, setOffset] = useState(0);
  const today = todayStr();
  const booked = new Set(availability?.bookedDates ?? []);
  const blocked = new Set(availability?.blockedDates ?? []);
  const base = new Date();
  const visible: Date[] = [];
  for (let i = 0; i < months; i++) visible.push(addMonths(base, offset + i));
  const maxOffset = 12 - months;

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">
          {MONTH_NAMES[visible[0]?.getMonth() ?? 0]} de {visible[0]?.getFullYear()}
          {months > 1 && visible[1]
            ? ` · ${MONTH_NAMES[visible[1].getMonth()]} de ${visible[1].getFullYear()}`
            : ""}
        </p>
        <span className="flex gap-1">
          <button
            type="button"
            aria-label="Meses anteriores"
            disabled={offset <= 0}
            onClick={() => setOffset((o) => Math.max(0, o - 1))}
            className="rounded-full border px-3 font-bold disabled:opacity-40"
            style={{ borderColor: "var(--border)" }}
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Próximos meses"
            disabled={offset >= maxOffset}
            onClick={() => setOffset((o) => Math.min(maxOffset, o + 1))}
            className="rounded-full border px-3 font-bold disabled:opacity-40"
            style={{ borderColor: "var(--border)" }}
          >
            ›
          </button>
        </span>
      </div>
      <div className={`mt-3 grid gap-6 ${months > 1 ? "sm:grid-cols-2" : ""}`}>
        {visible.map((monthDate) => {
          const y = monthDate.getFullYear();
          const m = monthDate.getMonth();
          const weeks = monthMatrix(y, m);
          return (
            <div key={`${y}-${m}`}>
              {months > 1 && (
                <p className="mb-1 text-sm font-bold">
                  {(MONTH_NAMES[m] ?? "").charAt(0).toUpperCase() + (MONTH_NAMES[m] ?? "").slice(1)} de {y}
                </p>
              )}
              <table className="w-full border-collapse text-center text-sm" aria-label={`Calendário de ${MONTH_NAMES[m]} de ${y}`}>
                <thead>
                  <tr>
                    {["D", "S", "T", "Q", "Q", "S", "S"].map((d, i) => (
                      <th key={i} className="py-1 text-xs font-semibold" style={{ color: "var(--dim)" }} scope="col">
                        {d}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {weeks.map((week, wi) => (
                    <tr key={wi}>
                      {week.map((day, di) => {
                        if (!day) return <td key={di} />;
                        const iso = toISODate(day);
                        const isPast = iso < today;
                        const isBooked = booked.has(iso);
                        const isBlocked = blocked.has(iso);
                        const occupied = isBooked || isBlocked;
                        const isSelected = selected === iso;
                        const label = occupied
                          ? `${day.getDate()} — ${isBooked ? "data já reservada" : "data indisponível"}`
                          : isPast
                            ? `${day.getDate()} — data passada`
                            : `${day.getDate()} — disponível`;
                        const cell = (
                          <span
                            className="mx-auto flex h-9 w-9 items-center justify-center rounded-full text-sm"
                            style={
                              isSelected
                                ? { background: "var(--accent)", color: "var(--accent-ink)", fontWeight: 800 }
                                : occupied
                                  ? { color: "var(--dim)", textDecoration: "line-through", opacity: 0.55 }
                                  : isPast
                                    ? { color: "var(--dim)", opacity: 0.4 }
                                    : { fontWeight: 600 }
                            }
                          >
                            {day.getDate()}
                          </span>
                        );
                        return (
                          <td key={di} className="py-0.5">
                            {onSelect && !occupied && !isPast ? (
                              <button
                                type="button"
                                onClick={() => onSelect(iso)}
                                aria-label={`Selecionar ${formatDate(iso)}`}
                                aria-pressed={isSelected}
                                className="rounded-full"
                              >
                                {cell}
                              </button>
                            ) : (
                              <span role="img" aria-label={label}>{cell}</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: "var(--dim)" }}>
        <span><span aria-hidden="true">●</span> Disponível</span>
        <span><s>15</s> Data ocupada ou indisponível</span>
        {selected && <span>Selecionada: <strong style={{ color: "var(--text)" }}>{formatDate(selected)}</strong></span>}
      </p>
    </div>
  );
}

function ListingImage({
  imageKey,
  title,
  className,
}: {
  imageKey: string | null;
  title: string;
  className: string;
}) {
  const src = imageKey ? IMAGES[imageKey] : undefined;
  if (!src) {
    return (
      <div
        className={`${className} flex items-center justify-center`}
        style={{ background: "var(--sand)" }}
        role="img"
        aria-label={title}
      >
        <span className="font-display text-4xl font-bold" style={{ color: "var(--accent)" }}>
          e
        </span>
      </div>
    );
  }
  return <img src={src} alt={title} className={`${className} object-cover`} loading="lazy" />;
}

type Tab = "inicio" | "carrinho" | "agenda" | "conversas" | "anunciar";

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("inicio");
  const [detailId, setDetailId] = useState<number | null>(null);
  const [chat, setChat] = useState<{
    id: number;
    companyName: string;
    listingTitle: string | null;
  } | null>(null);
  const [success, setSuccess] = useState<{
    orderId: number;
    totalCents: number;
    bookingsCreated: number;
  } | null>(null);
  const { user: authUser, loading: authLoading, signOut } = useAuth();
  const user: CurrentUser | null = authUser;
  const [authMode, setAuthMode] = useState<"login" | "cadastro" | null>(null);
  const [verifyState, setVerifyState] = useState<{
    email: string;
    resendCooldownSeconds: number;
  } | null>(null);
  // E-mail do login/cadastro recém-concluído, aguardando o estado de auth
  // assentar para decidir o destino (conta ou verificação de e-mail).
  const [pendingAuthEmail, setPendingAuthEmail] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [companyProfileId, setCompanyProfileId] = useState<number | null>(null);

  const catalog = useQuery({ queryKey: ["catalog"], queryFn: () => api.getCatalog({}) });
  const cart = useQuery({ queryKey: ["cart"], queryFn: () => api.getCart({}) });
  const cartCount = (cart.data?.items ?? []).reduce((s, i) => s + i.qty, 0);

  const favoritesQuery = useQuery({ queryKey: ["favorites"], queryFn: () => api.getFavorites({}) });
  const favoriteIds = useMemo(
    () => new Set(favoritesQuery.data?.listingIds ?? []),
    [favoritesQuery.data],
  );
  const toggleFavorite = useMutation({
    mutationFn: (listingId: number) => api.toggleFavorite({ listingId }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["favorites"] }),
    onError: () => undefined,
  });

  // Depois de entrar ou criar a conta, decide o destino quando o estado de
  // autenticação assentar: conta verificada abre "Minha conta"; caso
  // contrário (ou sem sessão, ex. cadastro aguardando o OTP) abre a tela de
  // verificação com o e-mail usado no login/cadastro.
  useEffect(() => {
    if (pendingAuthEmail == null || authLoading) return;
    const email = pendingAuthEmail;
    setPendingAuthEmail(null);
    if (user?.emailVerified) {
      setAccountOpen(true);
    } else {
      setVerifyState({ email, resendCooldownSeconds: 0 });
    }
  }, [pendingAuthEmail, authLoading, user]);

  const handleAuthSuccess = (email: string, resendCooldownSeconds = 0) => {
    setAuthMode(null);
    setAccountOpen(false);
    setVerifyState(null);
    // O cadastro acabou de enviar o código: o botão de reenvio já nasce em
    // contagem regressiva de 60 s. No login, sem código recém-enviado, é 0.
    if (resendCooldownSeconds > 0) {
      setVerifyState({ email, resendCooldownSeconds });
      return;
    }
    setPendingAuthEmail(email);
  };
  const openVerifyEmail = () => {
    if (!user) return;
    setAccountOpen(false);
    setAuthMode(null);
    setDetailId(null);
    setChat(null);
    setSuccess(null);
    setCompanyProfileId(null);
    setVerifyState({ email: user.email, resendCooldownSeconds: 0 });
  };
  const handleVerified = () => {
    setVerifyState(null);
    setAccountOpen(true);
  };
  const needsVerification = !!user && !user.emailVerified;
  const goAnunciar = () => {
    if (needsVerification) {
      openVerifyEmail();
      return;
    }
    goTab("anunciar");
  };
  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await signOut();
    } finally {
      setLoggingOut(false);
    }
    setAccountOpen(false);
    setVerifyState(null);
    setPendingAuthEmail(null);
  };

  const openListing = (id: number) => {
    setDetailId(id);
    setChat(null);
    setSuccess(null);
    setAccountOpen(false);
    setAuthMode(null);
    setVerifyState(null);
    setCompanyProfileId(null);
  };
  const openCompany = (id: number) => {
    setCompanyProfileId(id);
    setDetailId(null);
    setChat(null);
    setSuccess(null);
    setAccountOpen(false);
    setAuthMode(null);
    setVerifyState(null);
  };
  const goTab = (t: Tab) => {
    setTab(t);
    setDetailId(null);
    setChat(null);
    setSuccess(null);
    setAccountOpen(false);
    setAuthMode(null);
    setVerifyState(null);
    setCompanyProfileId(null);
  };

  const showSearch =
    tab === "inicio" && detailId == null && chat == null && success == null && authMode == null && verifyState == null && !accountOpen && companyProfileId == null;

  return (
    <div className="min-h-screen" style={{ background: "var(--bg)", color: "var(--text)" }}>
      <header className="sticky top-0 z-40 border-b" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <p className="font-display shrink-0 text-xl font-extrabold tracking-tight" style={{ color: "var(--accent)" }}>
          event<span style={{ color: "var(--text)" }}>.</span>
        </p>
        {showSearch && (
          <label className="hidden max-w-lg flex-1 sm:block">
            <span className="sr-only">Buscar espaços, serviços e equipamentos</span>
            <span
              className="flex items-center gap-2.5 rounded-full border px-4 py-1 shadow-[0_3px_12px_rgba(14,116,233,0.12)]"
              style={{ borderColor: "var(--border)", background: "var(--surface)" }}
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" style={{ color: "var(--accent)" }} aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20.5 20.5-4-4" />
              </svg>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar chácara, buffet, som…"
                className="w-full bg-transparent text-sm font-medium outline-none"
                style={{ color: "var(--text)" }}
              />
            </span>
          </label>
        )}
        {user ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setAccountOpen(true);
                setDetailId(null);
                setChat(null);
                setSuccess(null);
                setAuthMode(null);
                setVerifyState(null);
                setCompanyProfileId(null);
              }}
              className="flex items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3 font-semibold"
              style={{ borderColor: "var(--border)", background: "var(--surface)" }}
              aria-label={`Minha conta: ${displayName(user)}`}
            >
              <span className="font-display flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold" style={{ background: "var(--sand)", color: "var(--accent)" }} aria-hidden="true">
                {displayName(user).charAt(0).toUpperCase()}
              </span>
              <span className="max-w-32 truncate text-sm">{displayName(user).split(" ")[0]}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
              className="text-sm font-semibold disabled:opacity-60"
              style={{ color: "var(--dim)" }}
            >
              Sair
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAuthMode("login")}
              className="rounded-full px-4 py-2 text-sm font-bold"
              style={{ color: "var(--accent)" }}
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => setAuthMode("cadastro")}
              className="rounded-full px-4 py-2 text-sm font-bold"
              style={{ background: "var(--accent)", color: "var(--accent-ink)" }}
            >
              Criar conta
            </button>
          </div>
        )}
        </div>
        {showSearch && (
          <div className="px-4 pb-3 sm:hidden">
            <label className="block">
              <span className="sr-only">Buscar espaços, serviços e equipamentos</span>
              <span
                className="flex items-center gap-2.5 rounded-full border px-4 py-0.5 shadow-[0_3px_12px_rgba(14,116,233,0.12)]"
                style={{ borderColor: "var(--border)", background: "var(--surface)" }}
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" style={{ color: "var(--accent)" }} aria-hidden="true">
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20.5 20.5-4-4" />
                </svg>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="O que você está planejando?"
                  className="w-full bg-transparent text-sm font-medium outline-none"
                  style={{ color: "var(--text)" }}
                />
              </span>
            </label>
          </div>
        )}
      </header>
      <main className="mx-auto w-full max-w-6xl px-4 pb-28">
        {authMode ? (
          <AuthView
            mode={authMode}
            onSwitchMode={(m) => setAuthMode(m)}
            onSuccess={handleAuthSuccess}
            onBack={() => setAuthMode(null)}
          />
        ) : verifyState ? (
          <VerifyEmailView
            email={verifyState.email}
            initialCooldownSeconds={verifyState.resendCooldownSeconds}
            onVerified={handleVerified}
            onLater={() => {
              setVerifyState(null);
              setAccountOpen(true);
            }}
          />
        ) : accountOpen && user ? (
          <ContaView
            user={user}
            favoriteListings={(catalog.data?.listings ?? []).filter((l) => favoriteIds.has(l.id))}
            onOpenListing={openListing}
            onGoAgenda={() => goTab("agenda")}
            onGoAnunciar={goAnunciar}
            onVerifyEmail={openVerifyEmail}
            onLogout={() => void handleLogout()}
            loggingOut={loggingOut}
          />
        ) : success ? (
          <SuccessScreen
            orderId={success.orderId}
            totalCents={success.totalCents}
            bookingsCreated={success.bookingsCreated}
            onSeeAgenda={() => goTab("agenda")}
            onKeepBrowsing={() => goTab("inicio")}
          />
        ) : chat ? (
          <ChatThread
            conversationId={chat.id}
            companyName={chat.companyName}
            listingTitle={chat.listingTitle}
            onBack={() => {
              setChat(null);
              setTab("conversas");
            }}
          />
        ) : companyProfileId != null ? (
          <CompanyProfileView
            companyId={companyProfileId}
            onBack={() => setCompanyProfileId(null)}
            onOpenListing={openListing}
            onOpenChat={(c) => setChat(c)}
            favoriteIds={favoriteIds}
            onToggleFavorite={(id) => toggleFavorite.mutate(id)}
          />
        ) : detailId != null ? (
          <ListingDetail
            listingId={detailId}
            listings={catalog.data?.listings ?? []}
            loading={catalog.isPending}
            onBack={() => setDetailId(null)}
            onOpenChat={(c) => setChat(c)}
            onGoCart={() => goTab("carrinho")}
            onOpenCompany={openCompany}
            isFavorite={favoriteIds.has(detailId)}
            onToggleFavorite={() => toggleFavorite.mutate(detailId)}
          />
        ) : tab === "inicio" ? (
          <HomeView
            catalog={catalog.data}
            loading={catalog.isPending}
            error={catalog.isError}
            onRetry={() => void catalog.refetch()}
            onOpenListing={openListing}
            onOpenCompany={openCompany}
            search={search}
            favoriteIds={favoriteIds}
            onToggleFavorite={(id) => toggleFavorite.mutate(id)}
          />
        ) : tab === "carrinho" ? (
          <CartView
            cart={cart.data}
            loading={cart.isPending}
            onBrowse={() => goTab("inicio")}
            onSuccess={(s) => setSuccess(s)}
            verificationBlocked={needsVerification}
            onVerifyEmail={openVerifyEmail}
          />
        ) : tab === "agenda" ? (
          <AgendaView onReview={openListing} />
        ) : tab === "conversas" ? (
          <ConversationsView
            onOpenChat={(c) => setChat(c)}
            onBrowse={() => goTab("inicio")}
          />
        ) : (
          <AnunciarView companies={catalog.data?.companies ?? []} />
        )}
      </main>

      <nav
        aria-label="Navegação principal"
        className="fixed inset-x-0 bottom-0 z-40 border-t pb-safe"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div className="mx-auto grid max-w-6xl grid-cols-5">
          <NavButton label="Início" active={tab === "inicio" && !detailId && !chat && !success && !authMode && !accountOpen && companyProfileId == null} onClick={() => goTab("inicio")} icon={<path d="M3 11.5 12 4l9 7.5M5.5 10v9h13v-9" />} />
          <NavButton label="Carrinho" badge={cartCount} active={tab === "carrinho"} onClick={() => goTab("carrinho")} icon={<path d="M3 4h2.5l2.2 11h10.6l2-8H7M9.5 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm8 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" />} />
          <NavButton label="Agenda" active={tab === "agenda"} onClick={() => goTab("agenda")} icon={<path d="M5 5h14v15H5zM5 9.5h14M8.5 3v4M15.5 3v4" />} />
          <NavButton label="Conversas" active={tab === "conversas" || chat != null} onClick={() => goTab("conversas")} icon={<path d="M4 5h16v11H9l-5 4z" />} />
          <NavButton label="Anunciar" active={tab === "anunciar" && verifyState == null} onClick={goAnunciar} icon={<path d="M12 5v14M5 12h14" />} />
        </div>
      </nav>
    </div>
  );
}

function NavButton({
  label,
  icon,
  active,
  badge,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  active: boolean;
  badge?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className="relative flex flex-col items-center gap-0.5 py-2 text-xs font-medium"
      style={{ color: active ? "var(--accent)" : "var(--dim)", minHeight: "3.25rem" }}
    >
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {icon}
      </svg>
      {label}
      {badge != null && badge > 0 && (
        <span
          className="absolute right-1/2 top-1 translate-x-5 rounded-full px-1.5 text-[10px] font-bold"
          style={{ background: "var(--accent)", color: "var(--accent-ink)" }}
        >
          {badge}
        </span>
      )}
    </button>
  );
}

/* ---------------------------------- Home ---------------------------------- */

function HomeView({
  catalog,
  loading,
  error,
  onRetry,
  onOpenListing,
  onOpenCompany,
  search,
  favoriteIds,
  onToggleFavorite,
}: {
  catalog: Catalog | undefined;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onOpenListing: (id: number) => void;
  onOpenCompany: (id: number) => void;
  search: string;
  favoriteIds: Set<number>;
  onToggleFavorite: (id: number) => void;
}) {
  const [category, setCategory] = useState("todos");
  const [occasion, setOccasion] = useState("todos");
  const [city, setCity] = useState("todas");
  const [neighborhood, setNeighborhood] = useState("todos");
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [view, setView] = useState<"grade" | "mapa">("grade");
  const queryClient = useQueryClient();
  const addToCart = useMutation({
    mutationFn: (listingId: number) => api.addToCart({ listingId, qty: 1 }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["cart"] }),
    onError: () => undefined,
  });

  const allListings = catalog?.listings ?? [];
  const cities = useMemo(
    () => [...new Set(allListings.map((l) => l.city))].sort(),
    [allListings],
  );
  const neighborhoods = useMemo(
    () =>
      [
        ...new Set(
          allListings
            .filter((l) => city === "todas" || l.city === city)
            .map((l) => l.neighborhood)
            .filter((n): n is string => Boolean(n)),
        ),
      ].sort(),
    [allListings, city],
  );

  const listings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allListings.filter((l) => {
      if (category === "venda" && l.kind !== "venda") return false;
      if (category !== "todos" && category !== "venda" && l.category !== category) return false;
      if (occasion !== "todos" && !l.occasions.includes(occasion)) return false;
      if (city !== "todas" && l.city !== city) return false;
      if (neighborhood !== "todos" && l.neighborhood !== neighborhood) return false;
      if (onlyFavorites && !favoriteIds.has(l.id)) return false;
      if (!q) return true;
      return (
        l.title.toLowerCase().includes(q) ||
        l.companyName.toLowerCase().includes(q) ||
        l.city.toLowerCase().includes(q) ||
        (l.neighborhood ?? "").toLowerCase().includes(q) ||
        l.description.toLowerCase().includes(q)
      );
    });
  }, [allListings, search, category, occasion, city, neighborhood, onlyFavorites, favoriteIds]);

  const featured = (catalog?.listings ?? []).find((l) => l.featured && l.imageKey);

  return (
    <div>
      <header>
        <h1 className="sr-only">Sua festa, do espaço ao buffet, num só lugar.</h1>
        <div className="scrollbar-none -mx-4 overflow-x-auto border-b px-4" style={{ borderColor: "var(--border)" }} role="group" aria-label="Categorias">
          <div className="flex min-w-max gap-6">
            {CATEGORIES.map((c) => {
              const active = category === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setCategory(c.key)}
                  aria-pressed={active}
                  className="flex flex-col items-center gap-1.5 whitespace-nowrap border-b-2 pb-2.5 pt-3 text-xs font-semibold"
                  style={{
                    color: active ? "var(--text)" : "var(--dim)",
                    borderColor: active ? "var(--text)" : "transparent",
                  }}
                >
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    {CATEGORY_ICONS[c.key] ?? CATEGORY_ICONS.todos}
                  </svg>
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>
        <p className="mt-5 text-sm font-bold">Qual é o seu evento?</p>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Tipos de evento">
          <button
            type="button"
            onClick={() => setOccasion("todos")}
            aria-pressed={occasion === "todos"}
            className="rounded-full px-4 py-2 text-sm font-semibold"
            style={
              occasion === "todos"
                ? { background: "var(--text)", color: "var(--bg)" }
                : { background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)" }
            }
          >
            Todos os eventos
          </button>
          {OCCASIONS.map((o) => (
            <button
              key={o.key}
              type="button"
              onClick={() => setOccasion(o.key)}
              aria-pressed={occasion === o.key}
              className="rounded-full px-4 py-2 text-sm font-semibold"
              style={
                occasion === o.key
                  ? { background: "var(--text)", color: "var(--bg)" }
                  : { background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)" }
              }
            >
              {o.label}
            </button>
          ))}
        </div>
      </header>

      {loading && <p className="py-16 text-center" style={{ color: "var(--dim)" }}>Carregando anúncios…</p>}
      {error && (
        <div className="py-16 text-center">
          <p style={{ color: "var(--dim)" }}>Não foi possível carregar os anúncios.</p>
          <button type="button" onClick={onRetry} className="mt-3 rounded-full px-5 py-2 font-semibold" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
            Tentar de novo
          </button>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="text-sm font-bold">Cidade</span>
          <select
            aria-label="Filtrar por cidade"
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              setNeighborhood("todos");
            }}
            className="mt-1 rounded-full border px-4 py-2 text-sm font-semibold"
            style={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text)" }}
          >
            <option value="todas">Todas as cidades</option>
            {cities.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-bold">Bairro</span>
          <select
            aria-label="Filtrar por bairro"
            value={neighborhood}
            onChange={(e) => setNeighborhood(e.target.value)}
            className="mt-1 rounded-full border px-4 py-2 text-sm font-semibold"
            style={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text)" }}
          >
            <option value="todos">Todos os bairros</option>
            {neighborhoods.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => setOnlyFavorites((v) => !v)}
          aria-pressed={onlyFavorites}
          className="rounded-full px-4 py-2 text-sm font-bold"
          style={
            onlyFavorites
              ? { background: "var(--accent)", color: "var(--accent-ink)" }
              : { background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)" }
          }
        >
          ♥ Meus favoritos{favoriteIds.size > 0 ? ` (${favoriteIds.size})` : ""}
        </button>
        <div className="ml-auto flex rounded-full border p-1" style={{ borderColor: "var(--border)" }} role="group" aria-label="Modo de exibição">
          <button
            type="button"
            onClick={() => setView("grade")}
            aria-pressed={view === "grade"}
            className="rounded-full px-4 py-1.5 text-sm font-bold"
            style={view === "grade" ? { background: "var(--text)", color: "var(--bg)" } : { color: "var(--dim)" }}
          >
            Grade
          </button>
          <button
            type="button"
            onClick={() => setView("mapa")}
            aria-pressed={view === "mapa"}
            className="rounded-full px-4 py-1.5 text-sm font-bold"
            style={view === "mapa" ? { background: "var(--text)", color: "var(--bg)" } : { color: "var(--dim)" }}
          >
            Mapa
          </button>
        </div>
      </div>

      {!loading && !error && featured && view === "grade" && category === "todos" && occasion === "todos" && city === "todas" && neighborhood === "todos" && !onlyFavorites && !search.trim() && (
        <button
          type="button"
          onClick={() => onOpenListing(featured.id)}
          className="relative mt-6 block w-full overflow-hidden rounded-3xl text-left"
          aria-label={`Destaque: ${featured.title}`}
        >
          <ListingImage imageKey={featured.imageKey} title={featured.title} className="h-64 w-full sm:h-80" />
          <span className="absolute inset-x-0 bottom-0 block bg-black/55 p-4 text-white">
            <span className="rounded-full px-2.5 py-1 text-xs font-bold shadow-sm" style={{ background: "var(--surface)", color: "var(--text)" }}>
              Destaque da semana
            </span>
            <span className="font-display mt-2 block text-2xl font-bold leading-snug">{featured.title}</span>
            <span className="mt-1 block text-sm text-white/85">
              {featured.companyName} · {featured.city} · <span className="font-display text-lg font-bold text-white">{brl.format(featured.priceCents / 100)}</span> {featured.unit}
            </span>
          </span>
        </button>
      )}

      {!loading && !error && view === "mapa" && (
        <MapView listings={listings} onOpenListing={onOpenListing} />
      )}

      {!loading && !error && view === "grade" && (
        <section aria-label="Anúncios" className="mt-8">
          <h2 className="font-display text-xl font-bold">
            {listings.length === 0 ? "Nenhum anúncio encontrado" : `${listings.length} ${listings.length === 1 ? "anúncio" : "anúncios"}`}
          </h2>
          {listings.length === 0 && (
            <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
              {onlyFavorites
                ? "Você ainda não salvou nenhum favorito. Toque no coração de um anúncio para guardar aqui."
                : "Tente outra busca ou categoria — ou cadastre sua empresa na aba Anunciar."}
            </p>
          )}
          <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {listings.map((l) => (
              <ListingCard
                key={l.id}
                listing={l}
                onOpen={() => onOpenListing(l.id)}
                onOpenCompany={() => onOpenCompany(l.companyId)}
                onQuickAdd={() => addToCart.mutate(l.id)}
                adding={addToCart.isPending && addToCart.variables === l.id}
                isFavorite={favoriteIds.has(l.id)}
                onToggleFavorite={() => onToggleFavorite(l.id)}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function MapView({
  listings,
  onOpenListing,
}: {
  listings: Listing[];
  onOpenListing: (id: number) => void;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const withCoords = listings.filter((l) => l.lat != null && l.lng != null);
  const groups = useMemo(() => {
    const map = new Map<string, { label: string; items: Listing[] }>();
    for (const l of listings) {
      const label = l.neighborhood ? `${l.neighborhood} · ${l.city}` : l.city;
      const g = map.get(label) ?? { label, items: [] };
      g.items.push(l);
      map.set(label, g);
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [listings]);
  const sel = listings.find((l) => l.id === selected) ?? null;

  return (
    <section aria-label="Mapa de anúncios" className="mt-6">
      <h2 className="font-display text-xl font-bold">Anúncios no mapa</h2>
      <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
        Os pinos marcam o bairro de cada anúncio. Toque em um anúncio da lista para ver os detalhes.
      </p>
      <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-[1.5fr_1fr]">
        <figure>
          <img
            src={mapaImg}
            alt="Mapa da região de Campinas, Valinhos e São Paulo com pinos nos bairros dos anúncios"
            className="w-full rounded-3xl border"
            style={{ borderColor: "var(--border)", width: 900, height: 560, maxWidth: "100%", objectFit: "cover" }}
            width={900}
            height={560}
          />
          <figcaption className="mt-1.5 text-xs" style={{ color: "var(--dim)" }}>
            <a href="https://www.facebook.com/maps/attribution_terms" target="_blank" rel="noopener" className="underline">
              © OpenStreetMap contributors, Map Data Legal Notices
            </a>
          </figcaption>
        </figure>
        <div>
          {sel ? (
            <div className="rounded-3xl border p-4" style={{ background: "var(--surface)", borderColor: "var(--accent)" }}>
              <ListingImage imageKey={sel.imageKey} title={sel.title} className="h-36 w-full rounded-2xl" />
              <p className="font-display mt-3 font-bold leading-snug">{sel.title}</p>
              <p className="text-sm" style={{ color: "var(--dim)" }}>
                {sel.neighborhood ? `${sel.neighborhood} · ` : ""}{sel.city} · {brl.format(sel.priceCents / 100)} {sel.unit}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => onOpenListing(sel.id)} className="rounded-full px-4 py-2 text-sm font-bold" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
                  Ver anúncio
                </button>
                <a href={mapsSearchUrl(sel)} target="_blank" rel="noopener" className="rounded-full border px-4 py-2 text-sm font-bold" style={{ borderColor: "var(--border)" }}>
                  Abrir no Google Maps
                </a>
                <button type="button" onClick={() => setSelected(null)} className="rounded-full px-4 py-2 text-sm font-semibold" style={{ color: "var(--dim)" }}>
                  Voltar à lista
                </button>
              </div>
            </div>
          ) : (
            <ul className="max-h-[560px] space-y-4 overflow-y-auto pr-1">
              {groups.map((g) => (
                <li key={g.label}>
                  <p className="text-sm font-bold">{g.label}</p>
                  <ul className="mt-1.5 space-y-1.5">
                    {g.items.map((l) => (
                      <li key={l.id}>
                        <button
                          type="button"
                          onClick={() => setSelected(l.id)}
                          aria-label={`Selecionar no mapa: ${l.title}`}
                          className="flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left"
                          style={{ background: "var(--surface)", borderColor: "var(--border)" }}
                        >
                          <ListingImage imageKey={l.imageKey} title={l.title} className="h-11 w-11 shrink-0 rounded-xl" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold">{l.title}</span>
                            <span className="block truncate text-xs" style={{ color: "var(--dim)" }}>
                              {l.companyName} · {brl.format(l.priceCents / 100)} {l.unit}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
              {groups.length === 0 && (
                <li className="text-sm" style={{ color: "var(--dim)" }}>
                  Nenhum anúncio com os filtros atuais.
                </li>
              )}
            </ul>
          )}
          <p className="mt-3 text-xs" style={{ color: "var(--dim)" }}>
            {withCoords.length} de {listings.length} anúncios com localização no mapa.
          </p>
        </div>
      </div>
    </section>
  );
}

function ListingCard({
  listing,
  onOpen,
  onOpenCompany,
  onQuickAdd,
  adding,
  isFavorite,
  onToggleFavorite,
}: {
  listing: Listing;
  onOpen: () => void;
  onOpenCompany: () => void;
  onQuickAdd: () => void;
  adding: boolean;
  isFavorite: boolean;
  onToggleFavorite: () => void;
}) {
  return (
    <article>
      <div className="relative">
        <button type="button" onClick={onOpen} className="block w-full text-left" aria-label={`Ver detalhes: ${listing.title}`}>
          <ListingImage imageKey={listing.imageKey} title={listing.title} className="aspect-[4/3] w-full rounded-2xl" />
        </button>
        <span
          className="absolute left-3 top-3 rounded-full px-2.5 py-1 text-xs font-bold shadow-sm"
          style={{ background: "var(--surface)", color: "var(--text)" }}
        >
          {KIND_LABEL[listing.kind]}
        </span>
        <button
          type="button"
          onClick={onToggleFavorite}
          aria-pressed={isFavorite}
          aria-label={isFavorite ? `Remover ${listing.title} dos favoritos` : `Salvar ${listing.title} nos favoritos`}
          className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full shadow-sm"
          style={{ background: "var(--surface)" }}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill={isFavorite ? "var(--accent)" : "none"} stroke={isFavorite ? "var(--accent)" : "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 20.7C6.4 17 3 13.6 3 9.6 3 7 5 5 7.4 5c1.7 0 3.4 1 4.6 2.7C13.2 6 14.9 5 16.6 5 19 5 21 7 21 9.6c0 4-3.4 7.4-9 11.1Z" />
          </svg>
        </button>
      </div>
      <button type="button" onClick={onOpen} className="block w-full text-left" aria-label={`Ver detalhes de ${listing.title}`}>
        <span className="block px-0.5 pt-3">
          <span className="flex items-start justify-between gap-3">
            <span className="font-display text-base font-bold leading-snug">{listing.title}</span>
            <span className="flex shrink-0 items-center gap-1">
              <Stars rating={listing.rating} />
              {listing.reviewsCount > 0 && (
                <span className="text-sm" style={{ color: "var(--dim)" }}>({listing.reviewsCount})</span>
              )}
            </span>
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm" style={{ color: "var(--dim)" }}>
            <span className="truncate">{listing.companyName}</span>
            {listing.companyVerified && <VerifiedBadge />}
            {listing.companyHasActivePlan && <PlanBadge plan={listing.companyPlan} />}
          </span>
          <span className="block truncate text-sm" style={{ color: "var(--dim)" }}>
            {listing.neighborhood ? `${listing.neighborhood} · ` : ""}{listing.city}
          </span>
          <span className="block truncate text-sm" style={{ color: "var(--dim)" }}>
            {CATEGORY_LABEL[listing.category] ?? listing.category}
            {listing.occasions.length > 0
              ? ` · Para ${listing.occasions.slice(0, 2).map((o) => OCCASION_LABEL[o] ?? o).join(" e ")}`
              : ""}
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-2 text-base">
            <span>
              <span className="font-display font-extrabold">{brl.format(listing.priceCents / 100)}</span>{" "}
              <span className="text-sm" style={{ color: "var(--dim)" }}>{listing.unit}</span>
            </span>
            {listing.companyHasActivePlan && <NoFeeBadge />}
          </span>
        </span>
      </button>
      <div className="flex flex-wrap items-center gap-2 px-0.5 pt-2.5">
        <button
          type="button"
          onClick={onQuickAdd}
          disabled={adding}
          className="rounded-full border px-4 py-2 text-sm font-bold disabled:opacity-60"
          style={{ borderColor: "var(--accent)", color: "var(--accent)", background: "var(--surface)" }}
        >
          {adding ? "Adicionando…" : "Adicionar ao carrinho"}
        </button>
        <button
          type="button"
          onClick={onOpenCompany}
          className="rounded-full px-3 py-2 text-sm font-semibold"
          style={{ color: "var(--dim)" }}
          aria-label={`Ver perfil da empresa ${listing.companyName}`}
        >
          Perfil da empresa
        </button>
      </div>
    </article>
  );
}

/* --------------------------------- Detail --------------------------------- */

function ListingDetail({
  listingId,
  listings,
  loading,
  onBack,
  onOpenChat,
  onGoCart,
  onOpenCompany,
  isFavorite,
  onToggleFavorite,
}: {
  listingId: number;
  listings: Listing[];
  loading: boolean;
  onBack: () => void;
  onOpenChat: (c: { id: number; companyName: string; listingTitle: string | null }) => void;
  onGoCart: () => void;
  onOpenCompany: (id: number) => void;
  isFavorite: boolean;
  onToggleFavorite: () => void;
}) {
  const queryClient = useQueryClient();
  const listing = listings.find((l) => l.id === listingId);
  const [qty, setQty] = useState(1);
  const [date, setDate] = useState("");
  const [dateError, setDateError] = useState("");
  const [added, setAdded] = useState(false);
  const [photoIdx, setPhotoIdx] = useState(0);

  const bookable = listing != null && listing.kind !== "venda";
  const availability = useQuery({
    queryKey: ["availability", listingId],
    queryFn: () => api.getAvailability({ listingId }),
    enabled: bookable,
  });
  const reviewsQuery = useQuery({
    queryKey: ["listing-reviews", listingId],
    queryFn: () => api.getListingReviews({ listingId }),
  });

  const addToCart = useMutation({
    mutationFn: () =>
      api.addToCart({
        listingId,
        qty,
        ...(date ? { eventDate: date } : {}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
      void queryClient.invalidateQueries({ queryKey: ["availability", listingId] });
      setAdded(true);
    },
    onError: (e) => setDateError(e instanceof Error ? e.message : "Não foi possível adicionar."),
  });
  const startChat = useMutation({
    mutationFn: () =>
      api.startConversation({ companyId: listing?.companyId ?? 0, listingId }),
    onSuccess: (r) => {
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
      if (listing) {
        onOpenChat({ id: r.conversationId, companyName: listing.companyName, listingTitle: listing.title });
      }
    },
    onError: (e) => setDateError(e instanceof Error ? e.message : "Não foi possível abrir a conversa."),
  });

  if (loading) return <p className="py-16 text-center" style={{ color: "var(--dim)" }}>Carregando…</p>;
  if (!listing) {
    return (
      <div className="py-16 text-center">
        <p style={{ color: "var(--dim)" }}>Anúncio não encontrado.</p>
        <button type="button" onClick={onBack} className="mt-3 font-semibold" style={{ color: "var(--accent)" }}>Voltar</button>
      </div>
    );
  }

  const gallery = listing.gallery.length > 0 ? listing.gallery : listing.imageKey ? [listing.imageKey] : [];
  const currentPhoto = gallery[Math.min(photoIdx, Math.max(0, gallery.length - 1))] ?? null;
  const occupied = new Set([
    ...(availability.data?.bookedDates ?? []),
    ...(availability.data?.blockedDates ?? []),
  ]);
  const dateOccupied = date !== "" && occupied.has(date);

  return (
    <div className="pt-4">
      <button type="button" onClick={onBack} className="font-semibold" style={{ color: "var(--accent)" }} aria-label="Voltar para a lista">
        ← Voltar
      </button>

      <div className="relative mt-3">
        <ListingImage imageKey={currentPhoto} title={listing.title} className="h-64 w-full rounded-3xl sm:h-96" />
        <button
          type="button"
          onClick={onToggleFavorite}
          aria-pressed={isFavorite}
          aria-label={isFavorite ? "Remover dos favoritos" : "Salvar nos favoritos"}
          className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full shadow"
          style={{ background: "var(--surface)" }}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill={isFavorite ? "var(--accent)" : "none"} stroke={isFavorite ? "var(--accent)" : "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 20.7C6.4 17 3 13.6 3 9.6 3 7 5 5 7.4 5c1.7 0 3.4 1 4.6 2.7C13.2 6 14.9 5 16.6 5 19 5 21 7 21 9.6c0 4-3.4 7.4-9 11.1Z" />
          </svg>
        </button>
      </div>
      {gallery.length > 1 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Galeria de fotos">
          {gallery.map((key, i) => (
            <button
              key={key}
              type="button"
              onClick={() => setPhotoIdx(i)}
              aria-label={`Foto ${i + 1} de ${gallery.length} de ${listing.title}`}
              aria-pressed={i === photoIdx}
              className="shrink-0 overflow-hidden rounded-xl"
              style={{ outline: i === photoIdx ? "2px solid var(--accent)" : "2px solid transparent" }}
            >
              <ListingImage imageKey={key} title={`${listing.title} — foto ${i + 1}`} className="h-16 w-24" />
            </button>
          ))}
        </div>
      )}

      <div className="mt-5">
        <p className="text-sm font-semibold" style={{ color: "var(--dim)" }}>
          {KIND_LABEL[listing.kind]} · {CATEGORY_LABEL[listing.category] ?? listing.category} ·{" "}
          {listing.neighborhood ? `${listing.neighborhood}, ` : ""}{listing.city}
        </p>
        <h1 className="font-display mt-1 text-3xl font-extrabold leading-tight">{listing.title}</h1>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm" style={{ color: "var(--dim)" }}>
          <Stars rating={listing.rating} />
          <span>
            {listing.reviewsCount > 0
              ? `${listing.reviewsCount} ${listing.reviewsCount === 1 ? "avaliação" : "avaliações"} neste anúncio`
              : "ainda sem avaliações neste anúncio"}
            {" · "}empresa com nota {listing.companyRating.toFixed(1).replace(".", ",")} em {listing.companyReviews} avaliações
          </span>
        </p>

        <button
          type="button"
          onClick={() => onOpenCompany(listing.companyId)}
          className="mt-4 flex w-full items-center gap-3 rounded-3xl border p-4 text-left"
          style={{ background: "var(--surface)", borderColor: "var(--border)" }}
          aria-label={`Ver perfil da empresa ${listing.companyName}`}
        >
          <span className="font-display flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-lg font-bold" style={{ background: "var(--sand)", color: "var(--accent)" }} aria-hidden="true">
            {listing.companyName.charAt(0)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-display font-bold">{listing.companyName}</span>
              {listing.companyVerified && <VerifiedBadge />}
              {listing.companyHasActivePlan && <PlanBadge plan={listing.companyPlan} />}
            </span>
            <span className="block truncate text-sm" style={{ color: "var(--dim)" }}>
              {listing.neighborhood ? `${listing.neighborhood} · ` : ""}{listing.city} · ver perfil, anúncios e avaliações →
            </span>
            {listing.companyHasActivePlan && (
              <span className="mt-1 block text-sm font-semibold" style={{ color: "var(--text)" }}>
                Assinante do Plano {PLAN_LABEL[listing.companyPlan] ?? listing.companyPlan} — sem taxa de serviço neste anúncio
                {listing.companyPlanExpiresAt ? ` até ${formatExpiry(listing.companyPlanExpiresAt)}` : ""}.
              </span>
            )}
          </span>
        </button>

        {listing.occasions.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2" aria-label="Tipos de evento atendidos">
            {listing.occasions.map((o) => (
              <span key={o} className="rounded-full px-3 py-1 text-xs font-semibold" style={{ background: "var(--sand)", color: "var(--text)" }}>
                {OCCASION_LABEL[o] ?? o}
              </span>
            ))}
          </div>
        )}
        <p className="mt-4 text-base leading-relaxed">{listing.description}</p>
        <p className="mt-3">
          <a href={mapsSearchUrl(listing)} target="_blank" rel="noopener" className="text-sm font-bold" style={{ color: "var(--accent)" }}>
            Ver localização no Google Maps
          </a>
        </p>

        {listing.cancellationPolicy && (
          <section aria-label="Política de cancelamento" className="mt-6 rounded-3xl border p-5" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
            <h2 className="font-display text-lg font-bold">Política de cancelamento</h2>
            <p className="mt-1.5 text-sm leading-relaxed" style={{ color: "var(--dim)" }}>
              {listing.cancellationPolicy}
            </p>
          </section>
        )}

        {bookable && (
          <section aria-label="Disponibilidade" className="mt-6 rounded-3xl border p-5" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
            <h2 className="font-display text-lg font-bold">Disponibilidade</h2>
            <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
              Toque em um dia livre para escolher a data do seu evento. Datas riscadas já estão reservadas ou indisponíveis.
            </p>
            <div className="mt-4">
              {availability.isPending ? (
                <p className="text-sm" style={{ color: "var(--dim)" }}>Carregando calendário…</p>
              ) : (
                <AvailabilityCalendar
                  availability={availability.data}
                  selected={date || undefined}
                  onSelect={(iso) => {
                    setDate(iso);
                    setDateError("");
                    setAdded(false);
                  }}
                />
              )}
            </div>
            <BlockDateManager listingId={listingId} availability={availability.data} />
          </section>
        )}

        <div className="mt-6 rounded-3xl border p-5" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
          <p>
            <span className="font-display text-3xl font-extrabold">
              {brl.format(listing.priceCents / 100)}
            </span>{" "}
            <span style={{ color: "var(--dim)" }}>{listing.unit}</span>
          </p>
          {listing.companyHasActivePlan ? (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
              <NoFeeBadge />
              <span style={{ color: "var(--dim)" }}>
                Empresa assinante do Plano {PLAN_LABEL[listing.companyPlan] ?? listing.companyPlan} — taxa de serviço de R$ 0 neste anúncio. Você paga só o valor do anúncio.
              </span>
            </p>
          ) : (
            <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
              Taxa de serviço do event: 10% do total pago, calculada no fechamento do pedido. Empresas com plano semestral ou anual ativo não têm essa taxa.
            </p>
          )}

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-sm font-semibold">Quantidade</span>
              <span className="mt-1 flex items-center gap-3">
                <button type="button" aria-label="Diminuir quantidade" onClick={() => setQty((q) => Math.max(1, q - 1))} className="rounded-full border px-3 font-bold" style={{ borderColor: "var(--border)" }}>−</button>
                <span className="font-display text-lg font-bold" aria-live="polite">{qty}</span>
                <button type="button" aria-label="Aumentar quantidade" onClick={() => setQty((q) => Math.min(500, q + 1))} className="rounded-full border px-3 font-bold" style={{ borderColor: "var(--border)" }}>+</button>
              </span>
            </label>
            {bookable && (
              <div>
                <span className="text-sm font-semibold">Data do evento</span>
                <p className="mt-1.5 text-sm" aria-live="polite">
                  {date ? (
                    <strong>{formatDate(date)}</strong>
                  ) : (
                    <span style={{ color: "var(--dim)" }}>Escolha no calendário acima</span>
                  )}
                  {dateOccupied && (
                    <span className="block font-semibold" style={{ color: "var(--accent)" }}>
                      Esta data ficou ocupada — escolha outra no calendário.
                    </span>
                  )}
                </p>
              </div>
            )}
          </div>

          {dateError && <p className="mt-3 text-sm font-medium" style={{ color: "var(--accent)" }}>{dateError}</p>}
          {added && (
            <p className="mt-3 text-sm font-semibold">
              Adicionado ao carrinho.{" "}
              <button type="button" onClick={onGoCart} className="underline" style={{ color: "var(--accent)" }}>
                Ver carrinho e fechar pedido
              </button>
            </p>
          )}

          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => {
                if (bookable && date && dateOccupied) {
                  setDateError("Esta data já está ocupada para este anúncio. Escolha outra data no calendário de disponibilidade.");
                  return;
                }
                setAdded(false);
                setDateError("");
                addToCart.mutate();
              }}
              disabled={addToCart.isPending}
              className="flex-1 rounded-full py-3 font-bold disabled:opacity-60"
              style={{ background: "var(--accent)", color: "var(--accent-ink)" }}
            >
              {addToCart.isPending ? "Adicionando…" : bookable ? "Adicionar e agendar" : "Adicionar ao carrinho"}
            </button>
            <button
              type="button"
              onClick={() => startChat.mutate()}
              disabled={startChat.isPending}
              className="flex-1 rounded-full border py-3 font-bold disabled:opacity-60"
              style={{ borderColor: "var(--accent)", color: "var(--accent)" }}
            >
              {startChat.isPending ? "Abrindo…" : "Conversar com a empresa"}
            </button>
          </div>
        </div>

        <ReviewsSection
          listingId={listingId}
          listingTitle={listing.title}
          data={reviewsQuery.data}
          loading={reviewsQuery.isPending}
          defaultName=""
        />
      </div>
    </div>
  );
}

function BlockDateManager({
  listingId,
  availability,
}: {
  listingId: number;
  availability: Availability | undefined;
}) {
  const queryClient = useQueryClient();
  const [blockDate, setBlockDate] = useState("");
  const [msg, setMsg] = useState("");
  const setBlocked = useMutation({
    mutationFn: (args: { date: string; blocked: boolean }) =>
      api.setBlockedDate({ listingId, date: args.date, blocked: args.blocked }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["availability", listingId] });
      setBlockDate("");
      setMsg("");
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Não foi possível atualizar o bloqueio."),
  });
  const blockedDates = availability?.blockedDates ?? [];
  return (
    <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--border)" }}>
      <h3 className="text-sm font-bold">Área da empresa · bloquear datas</h3>
      <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
        Bloqueie dias de manutenção ou indisponibilidade para eles não serem vendidos.
      </p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="sr-only">Data para bloquear</span>
          <input
            type="date"
            aria-label="Data para bloquear"
            min={todayStr()}
            value={blockDate}
            onChange={(e) => setBlockDate(e.target.value)}
            className="rounded-xl border px-3 py-2"
            style={{ background: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" }}
          />
        </label>
        <button
          type="button"
          disabled={!blockDate || setBlocked.isPending}
          onClick={() => {
            if (!blockDate) {
              setMsg("Escolha a data que quer bloquear.");
              return;
            }
            setBlocked.mutate({ date: blockDate, blocked: true });
          }}
          className="rounded-full border px-4 py-2 text-sm font-bold disabled:opacity-50"
          style={{ borderColor: "var(--accent)", color: "var(--accent)" }}
        >
          Bloquear data
        </button>
      </div>
      {msg && <p className="mt-2 text-sm font-medium" style={{ color: "var(--accent)" }}>{msg}</p>}
      {blockedDates.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Datas bloqueadas">
          {blockedDates.map((d) => (
            <li key={d} className="flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold" style={{ background: "var(--sand)" }}>
              {formatDate(d)}
              <button
                type="button"
                onClick={() => setBlocked.mutate({ date: d, blocked: false })}
                aria-label={`Desbloquear ${formatDate(d)}`}
                className="font-bold"
                style={{ color: "var(--accent)" }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReviewsSection({
  listingId,
  listingTitle,
  data,
  loading,
  defaultName,
}: {
  listingId: number;
  listingTitle: string;
  data: ListingReviews | undefined;
  loading: boolean;
  defaultName: string;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(defaultName);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [formError, setFormError] = useState("");
  const [sent, setSent] = useState(false);

  const addReview = useMutation({
    mutationFn: () =>
      api.addReview({ listingId, authorName: name.trim(), rating, comment: comment.trim() }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["listing-reviews", listingId] });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      setComment("");
      setRating(5);
      setSent(true);
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : "Não foi possível publicar a avaliação."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setFormError("Informe seu nome para assinar a avaliação.");
      return;
    }
    if (comment.trim().length < 3) {
      setFormError("Conte um pouco como foi sua experiência (mín. 3 caracteres).");
      return;
    }
    setFormError("");
    setSent(false);
    addReview.mutate();
  };

  const inputCls = "mt-1 w-full rounded-xl border px-3 py-2.5";
  const inputStyle = { background: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" } as const;

  return (
    <section aria-label="Avaliações" className="mt-6 rounded-3xl border p-5" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-lg font-bold">Avaliações</h2>
        {data && data.count > 0 && (
          <span className="flex items-center gap-2">
            <StarsRow rating={data.average} />
            <span className="text-sm font-semibold">{data.average.toFixed(1).replace(".", ",")} · {data.count} {data.count === 1 ? "avaliação" : "avaliações"}</span>
          </span>
        )}
      </div>
      {loading && <p className="mt-3 text-sm" style={{ color: "var(--dim)" }}>Carregando avaliações…</p>}
      {data && data.count === 0 && (
        <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
          Ainda não há avaliações para este anúncio. Contratou este serviço? Seja a primeira pessoa a avaliar.
        </p>
      )}
      <ul className="mt-4 space-y-4">
        {(data?.reviews ?? []).map((r) => (
          <li key={r.id} className="border-b pb-4 last:border-b-0 last:pb-0" style={{ borderColor: "var(--border)" }}>
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-display flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold" style={{ background: "var(--sand)", color: "var(--accent)" }} aria-hidden="true">
                {r.authorName.charAt(0).toUpperCase()}
              </span>
              <span className="font-bold">{r.authorName}</span>
              <StarsRow rating={r.rating} size="text-sm" />
              <span className="text-xs" style={{ color: "var(--dim)" }}>
                {new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric" }).format(new Date(r.createdAt))}
              </span>
            </p>
            <p className="mt-1.5 text-sm leading-relaxed">{r.comment}</p>
          </li>
        ))}
      </ul>

      <form onSubmit={submit} className="mt-5 border-t pt-4" style={{ borderColor: "var(--border)" }}>
        <h3 className="font-display font-bold">Avaliar {listingTitle}</h3>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-sm font-semibold">Seu nome</span>
            <input {...FIELDS.addReview.authorName} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Maria S." className={inputCls} style={inputStyle} />
          </label>
          <fieldset>
            <legend className="text-sm font-semibold">Sua nota</legend>
            <div className="mt-1.5 flex gap-1" role="radiogroup" aria-label="Nota de 1 a 5 estrelas">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={`${n} ${n === 1 ? "estrela" : "estrelas"}`}
                  onClick={() => setRating(n)}
                  className="px-1 text-2xl leading-none"
                  style={{ color: n <= rating ? "var(--amber)" : "var(--border)" }}
                >
                  ★
                </button>
              ))}
            </div>
          </fieldset>
        </div>
        <label className="mt-3 block">
          <span className="text-sm font-semibold">Seu comentário</span>
          <textarea {...FIELDS.addReview.comment} value={comment} onChange={(e) => setComment(e.target.value)} rows={3} placeholder="Como foi o atendimento, a qualidade, a pontualidade…" className={inputCls} style={inputStyle} />
        </label>
        {formError && <p className="mt-2 text-sm font-medium" style={{ color: "var(--accent)" }}>{formError}</p>}
        {sent && <p className="mt-2 text-sm font-semibold">Avaliação publicada. Obrigado por compartilhar!</p>}
        <button type="submit" disabled={addReview.isPending} className="mt-3 rounded-full px-5 py-2.5 font-bold disabled:opacity-60" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
          {addReview.isPending ? "Publicando…" : "Publicar avaliação"}
        </button>
      </form>
    </section>
  );
}

function CompanyProfileView({
  companyId,
  onBack,
  onOpenListing,
  onOpenChat,
  favoriteIds,
  onToggleFavorite,
}: {
  companyId: number;
  onBack: () => void;
  onOpenListing: (id: number) => void;
  onOpenChat: (c: { id: number; companyName: string; listingTitle: string | null }) => void;
  favoriteIds: Set<number>;
  onToggleFavorite: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const profile = useQuery({
    queryKey: ["company-profile", companyId],
    queryFn: () => api.getCompanyProfile({ companyId }),
  });
  const data: CompanyProfile | undefined = profile.data;
  const company = data?.company ?? null;

  const startChat = useMutation({
    mutationFn: () => api.startConversation({ companyId }),
    onSuccess: (r) => {
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
      if (company) {
        onOpenChat({ id: r.conversationId, companyName: company.name, listingTitle: null });
      }
    },
  });
  const addToCart = useMutation({
    mutationFn: (listingId: number) => api.addToCart({ listingId, qty: 1 }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["cart"] }),
    onError: () => undefined,
  });

  return (
    <div className="pt-4">
      <button type="button" onClick={onBack} className="font-semibold" style={{ color: "var(--accent)" }} aria-label="Voltar">
        ← Voltar
      </button>
      {profile.isPending && <p className="py-16 text-center" style={{ color: "var(--dim)" }}>Carregando perfil…</p>}
      {data && !company && (
        <p className="py-16 text-center" style={{ color: "var(--dim)" }}>Empresa não encontrada.</p>
      )}
      {company && (
        <div className="mt-4">
          <div className="flex flex-wrap items-start gap-4">
            <span className="font-display flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-2xl font-bold" style={{ background: "var(--sand)", color: "var(--accent)" }} aria-hidden="true">
              {company.name.charAt(0)}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="font-display flex flex-wrap items-center gap-2 text-3xl font-extrabold leading-tight">
                {company.name}
                {company.verified && <VerifiedBadge />}
                {company.hasActivePlan && <PlanBadge plan={company.plan} />}
              </h1>
              <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
                {CATEGORY_LABEL[company.category] ?? company.category} ·{" "}
                {company.neighborhood ? `${company.neighborhood}, ` : ""}{company.city} · no event desde{" "}
                {new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(new Date(company.memberSince))}
              </p>
              <p className="mt-1.5 flex items-center gap-2 text-sm">
                <Stars rating={company.rating} />
                <span style={{ color: "var(--dim)" }}>{company.reviewsCount} avaliações de clientes</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => startChat.mutate()}
              disabled={startChat.isPending}
              className="rounded-full border px-5 py-2.5 font-bold disabled:opacity-60"
              style={{ borderColor: "var(--accent)", color: "var(--accent)" }}
            >
              {startChat.isPending ? "Abrindo…" : "Conversar"}
            </button>
          </div>

          <p className="mt-4 max-w-3xl text-base leading-relaxed">{company.description}</p>

          {company.hasActivePlan ? (
            <section aria-label="Plano da empresa" className="mt-6 rounded-3xl border p-5" style={{ background: "var(--sand)", borderColor: "var(--accent)" }}>
              <h2 className="font-display flex flex-wrap items-center gap-2 text-lg font-bold">
                Plano {PLAN_LABEL[company.plan] ?? company.plan} ativo <NoFeeBadge />
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed" style={{ color: "var(--dim)" }}>
                Esta empresa é assinante — nas vendas dela pelo event não há taxa de serviço
                {company.planExpiresAt ? ` até ${formatExpiry(company.planExpiresAt)}` : ""}. Você paga só o valor dos anúncios.
              </p>
            </section>
          ) : (
            <section aria-label="Plano da empresa" className="mt-6 rounded-3xl border p-5" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
              <h2 className="font-display text-lg font-bold">Taxa de serviço</h2>
              <p className="mt-1.5 text-sm leading-relaxed" style={{ color: "var(--dim)" }}>
                Esta empresa está no modelo por venda: a taxa de serviço de 10% do total aparece no fechamento do pedido. Empresas com plano semestral ou anual ativo vendem sem taxa.
              </p>
            </section>
          )}

          {company.cancellationPolicy && (
            <section aria-label="Política de cancelamento da empresa" className="mt-6 rounded-3xl border p-5" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
              <h2 className="font-display text-lg font-bold">Política de cancelamento</h2>
              <p className="mt-1.5 text-sm leading-relaxed" style={{ color: "var(--dim)" }}>{company.cancellationPolicy}</p>
            </section>
          )}

          <section aria-label="Anúncios da empresa" className="mt-8">
            <h2 className="font-display text-xl font-bold">
              Anúncios de {company.name} ({data?.listings.length ?? 0})
            </h2>
            <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {(data?.listings ?? []).map((l) => (
                <ListingCard
                  key={l.id}
                  listing={l}
                  onOpen={() => onOpenListing(l.id)}
                  onOpenCompany={() => undefined}
                  onQuickAdd={() => addToCart.mutate(l.id)}
                  adding={addToCart.isPending && addToCart.variables === l.id}
                  isFavorite={favoriteIds.has(l.id)}
                  onToggleFavorite={() => onToggleFavorite(l.id)}
                />
              ))}
            </div>
            {(data?.listings.length ?? 0) === 0 && (
              <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>Esta empresa ainda não publicou anúncios.</p>
            )}
          </section>

          <section aria-label="Avaliações da empresa" className="mt-8 rounded-3xl border p-5" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
            <h2 className="font-display text-lg font-bold">Avaliações recebidas</h2>
            {(data?.reviews.length ?? 0) === 0 && (
              <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>Ainda não há avaliações escritas nos anúncios desta empresa.</p>
            )}
            <ul className="mt-4 space-y-4">
              {(data?.reviews ?? []).map((r) => (
                <li key={r.id} className="border-b pb-4 last:border-b-0 last:pb-0" style={{ borderColor: "var(--border)" }}>
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-bold">{r.authorName}</span>
                    <StarsRow rating={r.rating} size="text-sm" />
                    <span className="text-xs" style={{ color: "var(--dim)" }}>
                      em {r.listingTitle} · {new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric" }).format(new Date(r.createdAt))}
                    </span>
                  </p>
                  <p className="mt-1 text-sm leading-relaxed">{r.comment}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------- Cart ---------------------------------- */

function CartView({
  cart,
  loading,
  onBrowse,
  onSuccess,
  verificationBlocked,
  onVerifyEmail,
}: {
  cart: CartData | undefined;
  loading: boolean;
  onBrowse: () => void;
  onSuccess: (s: { orderId: number; totalCents: number; bookingsCreated: number }) => void;
  verificationBlocked: boolean;
  onVerifyEmail: () => void;
}) {
  const queryClient = useQueryClient();
  const [payment, setPayment] = useState<"pix" | "cartao">("pix");
  const [eventDate, setEventDate] = useState("");
  const [startTime, setStartTime] = useState("14:00");
  const [guests, setGuests] = useState("50");
  const [formError, setFormError] = useState("");

  const invalidateCart = () => void queryClient.invalidateQueries({ queryKey: ["cart"] });
  const setQty = useMutation({
    mutationFn: (args: { id: number; qty: number }) => api.setCartQty(args),
    onSuccess: invalidateCart,
    onError: (e) => setFormError(e instanceof Error ? e.message : "Erro ao atualizar o carrinho."),
  });
  const removeItem = useMutation({
    mutationFn: (id: number) => api.removeCartItem({ id }),
    onSuccess: invalidateCart,
    onError: (e) => setFormError(e instanceof Error ? e.message : "Erro ao remover o item."),
  });
  const checkout = useMutation({
    mutationFn: () =>
      api.checkout({
        paymentMethod: payment,
        ...(eventDate ? { eventDate } : {}),
        startTime,
        guests: Math.max(1, Number.parseInt(guests, 10) || 50),
      }),
    onSuccess: (r) => {
      invalidateCart();
      void queryClient.invalidateQueries({ queryKey: ["my-area"] });
      onSuccess({ orderId: r.orderId, totalCents: r.totals.totalCents, bookingsCreated: r.bookingsCreated });
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : "Não foi possível finalizar o pedido."),
  });

  const items = cart?.items ?? [];
  const totals = cart?.totals ?? { subtotalCents: 0, exemptSubtotalCents: 0, taxableSubtotalCents: 0, feeCents: 0, totalCents: 0 };
  const allExempt = totals.subtotalCents > 0 && totals.taxableSubtotalCents === 0;
  const someExempt = totals.exemptSubtotalCents > 0 && totals.taxableSubtotalCents > 0;
  const bookableWithoutDate = items.some((i) => i.kind !== "venda" && !i.eventDate);
  const hasBookable = items.some((i) => i.kind !== "venda");

  const submitCheckout = () => {
    if (verificationBlocked) {
      setFormError("Verifique seu e-mail para finalizar a compra.");
      return;
    }
    if (bookableWithoutDate && !eventDate) {
      setFormError("Escolha a data do evento para concluir a reserva dos itens de aluguel/serviço.");
      return;
    }
    setFormError("");
    checkout.mutate();
  };

  return (
    <div className="pt-6">
      <h1 className="font-display text-3xl font-extrabold">Seu carrinho</h1>
      {loading && <p className="py-12 text-center" style={{ color: "var(--dim)" }}>Carregando…</p>}
      {!loading && items.length === 0 && (
        <div className="py-12 text-center">
          <p style={{ color: "var(--dim)" }}>Seu carrinho está vazio. Que tal montar sua festa?</p>
          <button type="button" onClick={onBrowse} className="mt-4 rounded-full px-5 py-2.5 font-bold" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
            Explorar anúncios
          </button>
        </div>
      )}
      {!loading && items.length > 0 && (
        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
          <ul className="space-y-4">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex gap-4 rounded-3xl border p-4"
                style={{ background: "var(--surface)", borderColor: "var(--border)" }}
              >
                <ListingImage imageKey={item.imageKey} title={item.title} className="h-20 w-20 shrink-0 rounded-2xl" />
                <div className="min-w-0 flex-1">
                  <p className="font-display font-bold leading-snug">{item.title}</p>
                  <p className="text-sm" style={{ color: "var(--dim)" }}>
                    {item.companyName} · {brl.format(item.unitPriceCents / 100)} {item.unit}
                  </p>
                  {item.companyHasActivePlan && (
                    <p className="mt-1"><NoFeeBadge /> <span className="text-xs font-semibold">Plano {PLAN_LABEL[item.companyPlan] ?? item.companyPlan} ativo</span></p>
                  )}
                  {item.eventDate && (
                    <p className="text-sm" style={{ color: "var(--dim)" }}>Data: {formatDate(item.eventDate)}</p>
                  )}
                  <div className="mt-2 flex items-center gap-3">
                    <button type="button" aria-label={`Diminuir quantidade de ${item.title}`} onClick={() => (item.qty > 1 ? setQty.mutate({ id: item.id, qty: item.qty - 1 }) : removeItem.mutate(item.id))} className="rounded-full border px-3 font-bold" style={{ borderColor: "var(--border)" }}>−</button>
                    <span className="font-semibold" aria-live="polite">{item.qty}</span>
                    <button type="button" aria-label={`Aumentar quantidade de ${item.title}`} onClick={() => setQty.mutate({ id: item.id, qty: item.qty + 1 })} className="rounded-full border px-3 font-bold" style={{ borderColor: "var(--border)" }}>+</button>
                    <button type="button" onClick={() => removeItem.mutate(item.id)} className="ml-auto text-sm font-semibold" style={{ color: "var(--accent)" }}>
                      Remover
                    </button>
                  </div>
                </div>
                <p className="font-display font-bold">{brl.format((item.unitPriceCents * item.qty) / 100)}</p>
              </li>
            ))}
          </ul>

          <section aria-label="Resumo e pagamento" className="h-fit rounded-3xl border p-5" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
            <h2 className="font-display text-lg font-bold">Resumo do pedido</h2>
            <dl className="mt-3 space-y-1.5 text-sm">
              <div className="flex justify-between"><dt>Subtotal</dt><dd>{brl.format(totals.subtotalCents / 100)}</dd></div>
              {totals.exemptSubtotalCents > 0 && (
                <div className="flex justify-between" style={{ color: "var(--dim)" }}>
                  <dt>Itens sem taxa (empresas com plano)</dt><dd>{brl.format(totals.exemptSubtotalCents / 100)}</dd>
                </div>
              )}
              {allExempt ? (
                <div className="flex justify-between font-semibold"><dt>Taxa de serviço</dt><dd>R$ 0,00 — sem taxa</dd></div>
              ) : someExempt ? (
                <div className="flex justify-between"><dt>Taxa de serviço (10% do total dos itens sem plano)</dt><dd>{brl.format(totals.feeCents / 100)}</dd></div>
              ) : (
                <div className="flex justify-between"><dt>Taxa de serviço (10% do total)</dt><dd>{brl.format(totals.feeCents / 100)}</dd></div>
              )}
              <div className="flex justify-between border-t pt-2 text-base font-bold" style={{ borderColor: "var(--border)" }}>
                <dt>Total</dt><dd>{brl.format(totals.totalCents / 100)}</dd>
              </div>
            </dl>
            {allExempt && (
              <p className="mt-3 rounded-2xl px-3 py-2 text-sm font-semibold" style={{ background: "var(--sand)" }}>
                Todas as empresas deste pedido são assinantes — nenhuma taxa de serviço foi cobrada.
              </p>
            )}
            {someExempt && (
              <p className="mt-3 rounded-2xl px-3 py-2 text-sm" style={{ background: "var(--sand)" }}>
                A taxa vale só para os itens de empresas sem plano. Itens de empresas assinantes entraram sem taxa.
              </p>
            )}

            {hasBookable && (
              <div className="mt-5 space-y-3">
                <h3 className="text-sm font-bold">Agendamento</h3>
                {bookableWithoutDate && (
                  <label className="block">
                    <span className="text-sm font-semibold">Data do evento</span>
                    <input type="date" aria-label="Data do evento" min={todayStr()} value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2" style={{ background: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" }} />
                  </label>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-sm font-semibold">Horário</span>
                    <input type="time" aria-label="Horário de início" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2" style={{ background: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" }} />
                  </label>
                  <label className="block">
                    <span className="text-sm font-semibold">Convidados</span>
                    <input {...FIELDS.checkout.guests} value={guests} onChange={(e) => setGuests(e.target.value)} inputMode="numeric" className="mt-1 w-full rounded-xl border px-3 py-2" style={{ background: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" }} />
                  </label>
                </div>
              </div>
            )}

            <fieldset className="mt-5">
              <legend className="text-sm font-bold">Pagamento (simulado no protótipo)</legend>
              <div className="mt-2 space-y-2">
                {(
                  [
                    { key: "pix", label: "Pix" },
                    { key: "cartao", label: "Cartão de crédito" },
                  ] as const
                ).map((opt) => (
                  <label key={opt.key} className="flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5" style={{ borderColor: payment === opt.key ? "var(--accent)" : "var(--border)" }}>
                    <input type="radio" name="pagamento" value={opt.key} checked={payment === opt.key} onChange={() => setPayment(opt.key)} />
                    <span className="font-semibold">{opt.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            {verificationBlocked && (
              <div className="mt-5 rounded-2xl px-3 py-3" style={{ background: "var(--sand)" }}>
                <p className="text-sm font-semibold">Verifique seu e-mail para finalizar a compra</p>
                <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
                  Sua conta está logada, mas o e-mail ainda não foi confirmado com o código de verificação.
                </p>
                <button type="button" onClick={onVerifyEmail} className="mt-3 rounded-full px-5 py-2.5 text-sm font-bold" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
                  Verificar e-mail
                </button>
              </div>
            )}
            {formError && <p className="mt-3 text-sm font-medium" style={{ color: "var(--accent)" }}>{formError}</p>}
            <button
              type="button"
              onClick={submitCheckout}
              disabled={checkout.isPending || verificationBlocked}
              className="mt-5 w-full rounded-full py-3 font-bold disabled:opacity-60"
              style={{ background: "var(--accent)", color: "var(--on-accent)" }}
            >
              {checkout.isPending ? "Processando…" : `Pagar ${brl.format(totals.totalCents / 100)}`}
            </button>
            <p className="mt-2 text-center text-xs" style={{ color: "var(--dim)" }}>
              Protótipo: nenhum valor real é cobrado.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}

function SuccessScreen({
  orderId,
  totalCents,
  bookingsCreated,
  onSeeAgenda,
  onKeepBrowsing,
}: {
  orderId: number;
  totalCents: number;
  bookingsCreated: number;
  onSeeAgenda: () => void;
  onKeepBrowsing: () => void;
}) {
  return (
    <div className="py-16 text-center">
      <p className="font-display text-6xl font-extrabold" style={{ color: "var(--accent)" }}>✓</p>
      <h1 className="font-display mt-3 text-3xl font-extrabold">Pedido #{orderId} confirmado!</h1>
      <p className="mx-auto mt-2 max-w-md" style={{ color: "var(--dim)" }}>
        Pagamento simulado de {brl.format(totalCents / 100)} aprovado.
        {bookingsCreated > 0
          ? ` ${bookingsCreated} ${bookingsCreated === 1 ? "agendamento foi criado" : "agendamentos foram criados"} para o seu evento.`
          : ""}
      </p>
      <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
        <button type="button" onClick={onSeeAgenda} className="rounded-full px-6 py-3 font-bold" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
          Ver minha agenda
        </button>
        <button type="button" onClick={onKeepBrowsing} className="rounded-full border px-6 py-3 font-bold" style={{ borderColor: "var(--border)" }}>
          Continuar explorando
        </button>
      </div>
    </div>
  );
}

/* ------------------------------- Login/Conta ------------------------------ */

function AuthView({
  mode,
  onSwitchMode,
  onSuccess,
  onBack,
}: {
  mode: "login" | "cadastro";
  onSwitchMode: (m: "login" | "cadastro") => void;
  // E-mail da conta + segundos restantes de espera antes de poder reenviar
  // o código (60 logo após o cadastro, quando o código acabou de ser
  // enviado; 0 no login).
  onSuccess: (email: string, resendCooldownSeconds?: number) => void;
  onBack: () => void;
}) {
  const { signIn, signUp } = useAuth();
  const [loginForm, setLoginForm] = useState({ email: "", password: "" });
  const [regForm, setRegForm] = useState({ name: "", email: "", password: "", confirm: "" });
  const [error, setError] = useState("");

  const login = useMutation({
    mutationFn: () => signIn(loginForm.email, loginForm.password),
    onSuccess: () => onSuccess(loginForm.email),
    onError: (e) => setError(ptAuthError(e)),
  });
  const register = useMutation({
    mutationFn: () => signUp(regForm.email, regForm.password, regForm.name),
    onSuccess: (r) => onSuccess(regForm.email, r.needsVerification ? 60 : 0),
    onError: (e) => setError(ptAuthError(e)),
  });

  const inputCls = "mt-1 w-full rounded-xl border px-3 py-2.5";
  const inputStyle = { background: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" } as const;

  const submitLogin = (e: FormEvent) => {
    e.preventDefault();
    if (!loginForm.email.trim() || !loginForm.password) {
      setError("Preencha e-mail e senha para entrar.");
      return;
    }
    setError("");
    login.mutate();
  };
  const submitRegister = (e: FormEvent) => {
    e.preventDefault();
    if (regForm.name.trim().length < 2) {
      setError("Informe seu nome completo.");
      return;
    }
    if (!regForm.email.includes("@")) {
      setError("Informe um e-mail válido.");
      return;
    }
    if (regForm.password.length < 6) {
      setError("A senha precisa ter pelo menos 6 caracteres.");
      return;
    }
    if (regForm.password !== regForm.confirm) {
      setError("A confirmação de senha não confere.");
      return;
    }
    setError("");
    register.mutate();
  };

  return (
    <div className="pt-4">
      <button type="button" onClick={onBack} className="font-semibold" style={{ color: "var(--accent)" }} aria-label="Voltar">
        ← Voltar
      </button>
      <div className="mx-auto mt-4 max-w-md rounded-3xl border p-6" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
        <div className="grid grid-cols-2 gap-2 rounded-full p-1" style={{ background: "var(--sand)" }} role="group" aria-label="Entrar ou criar conta">
          <button
            type="button"
            onClick={() => { onSwitchMode("login"); setError(""); }}
            aria-pressed={mode === "login"}
            className="rounded-full py-2 font-bold"
            style={mode === "login" ? { background: "var(--surface)", color: "var(--text)" } : { color: "var(--dim)" }}
          >
            Entrar
          </button>
          <button
            type="button"
            onClick={() => { onSwitchMode("cadastro"); setError(""); }}
            aria-pressed={mode === "cadastro"}
            className="rounded-full py-2 font-bold"
            style={mode === "cadastro" ? { background: "var(--surface)", color: "var(--text)" } : { color: "var(--dim)" }}
          >
            Criar conta
          </button>
        </div>

        {mode === "login" ? (
          <form onSubmit={submitLogin} className="mt-5">
            <h1 className="font-display text-2xl font-extrabold">Bem-vindo de volta</h1>
            <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
              Entre para ver seus pedidos, agendamentos e conversas.
            </p>
            <label className="mt-4 block">
              <span className="text-sm font-semibold">E-mail</span>
              <input {...FIELDS.login.email} value={loginForm.email} onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })} placeholder="voce@email.com" autoComplete="email" className={inputCls} style={inputStyle} />
            </label>
            <label className="mt-3 block">
              <span className="text-sm font-semibold">Senha</span>
              <input {...FIELDS.login.password} type="password" value={loginForm.password} onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })} placeholder="Sua senha" autoComplete="current-password" className={inputCls} style={inputStyle} />
            </label>
            {error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--accent)" }}>{error}</p>}
            <button type="submit" disabled={login.isPending} className="mt-5 w-full rounded-full py-3 font-bold disabled:opacity-60" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
              {login.isPending ? "Entrando…" : "Entrar"}
            </button>
            <p className="mt-4 text-center text-sm" style={{ color: "var(--dim)" }}>
              Ainda não tem conta?{" "}
              <button type="button" onClick={() => { onSwitchMode("cadastro"); setError(""); }} className="font-bold" style={{ color: "var(--accent)" }}>
                Cadastre-se
              </button>
            </p>
          </form>
        ) : (
          <form onSubmit={submitRegister} className="mt-5">
            <h1 className="font-display text-2xl font-extrabold">Criar sua conta</h1>
            <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
              Com uma conta você contrata, agenda e anuncia seus serviços.
            </p>
            <label className="mt-4 block">
              <span className="text-sm font-semibold">Nome completo</span>
              <input {...FIELDS.registerUser.name} value={regForm.name} onChange={(e) => setRegForm({ ...regForm, name: e.target.value })} placeholder="Seu nome" autoComplete="name" className={inputCls} style={inputStyle} />
            </label>
            <label className="mt-3 block">
              <span className="text-sm font-semibold">E-mail</span>
              <input {...FIELDS.registerUser.email} value={regForm.email} onChange={(e) => setRegForm({ ...regForm, email: e.target.value })} placeholder="voce@email.com" autoComplete="email" className={inputCls} style={inputStyle} />
            </label>
            <label className="mt-3 block">
              <span className="text-sm font-semibold">Senha</span>
              <input {...FIELDS.registerUser.password} type="password" value={regForm.password} onChange={(e) => setRegForm({ ...regForm, password: e.target.value })} placeholder="Mínimo de 6 caracteres" autoComplete="new-password" className={inputCls} style={inputStyle} />
            </label>
            <label className="mt-3 block">
              <span className="text-sm font-semibold">Confirmar senha</span>
              <input type="password" aria-label="Confirmar senha" value={regForm.confirm} onChange={(e) => setRegForm({ ...regForm, confirm: e.target.value })} placeholder="Repita a senha" autoComplete="new-password" className={inputCls} style={inputStyle} />
            </label>
            {error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--accent)" }}>{error}</p>}
            <p className="mt-3 text-sm" style={{ color: "var(--dim)" }}>
              Depois de criar a conta, você confirma este e-mail com um código de 6 dígitos para liberar anúncios, planos e compras.
            </p>
            <button type="submit" disabled={register.isPending} className="mt-5 w-full rounded-full py-3 font-bold disabled:opacity-60" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
              {register.isPending ? "Criando conta…" : "Criar conta"}
            </button>
            <p className="mt-4 text-center text-sm" style={{ color: "var(--dim)" }}>
              Já tem conta?{" "}
              <button type="button" onClick={() => { onSwitchMode("login"); setError(""); }} className="font-bold" style={{ color: "var(--accent)" }}>
                Entrar
              </button>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}

function VerifyEmailView({
  email,
  initialCooldownSeconds = 0,
  onVerified,
  onLater,
}: {
  email: string;
  // Segundos restantes de espera antes de poder reenviar o código (60 logo
  // após o cadastro, quando o código acabou de ser enviado).
  initialCooldownSeconds?: number;
  onVerified: () => void;
  onLater: () => void;
}) {
  const { verifyOtp, resendOtp } = useAuth();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cooldownLeft, setCooldownLeft] = useState(initialCooldownSeconds);

  // Contagem regressiva de 60 s entre reenvios do código.
  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const t = window.setTimeout(() => setCooldownLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldownLeft]);

  const verify = useMutation({
    mutationFn: () => verifyOtp(email, code.trim()),
    onSuccess: () => onVerified(),
    onError: (e) => setError(ptAuthError(e)),
  });
  const resend = useMutation({
    mutationFn: () => resendOtp(email),
    onSuccess: (r) => {
      setCode("");
      setError("");
      setNotice("Novo código enviado para o seu e-mail. Ele vale por 15 minutos.");
      setCooldownLeft(r.retryAfterSeconds > 0 ? r.retryAfterSeconds : 60);
    },
    onError: (e) => setError(ptAuthError(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) {
      setError("Digite o código de 6 dígitos.");
      return;
    }
    setError("");
    verify.mutate();
  };

  const inputCls = "mt-1 w-full rounded-xl border px-3 py-2.5 text-center text-2xl font-extrabold tracking-[0.4em]";
  const inputStyle = { background: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" } as const;

  return (
    <div className="pt-4">
      <div className="mx-auto mt-4 max-w-md rounded-3xl border p-6" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
        <h1 className="font-display text-2xl font-extrabold">Verifique seu e-mail</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
          Enviamos um código de 6 dígitos para <strong style={{ color: "var(--text)" }}>{email}</strong>. Digite o código para confirmar que o e-mail é seu. O código vale por 15 minutos.
        </p>
        <p className="mt-4 rounded-2xl px-4 py-3 text-sm" style={{ background: "var(--sand)" }}>
          Não recebeu o código? Confira a caixa de spam ou toque em <strong>“Reenviar código”</strong> abaixo.
        </p>

        <form onSubmit={submit} className="mt-5">
          <label className="block">
            <span className="text-sm font-semibold">Código de verificação</span>
            <input
              {...FIELDS.verifyEmail.code}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="000000"
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-label="Código de verificação de 6 dígitos"
              className={inputCls}
              style={inputStyle}
            />
          </label>
          {error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--accent)" }}>{error}</p>}
          {notice && !error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--dim)" }}>{notice}</p>}
          <button type="submit" disabled={verify.isPending} className="mt-5 w-full rounded-full py-3 font-bold disabled:opacity-60" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
            {verify.isPending ? "Verificando…" : "Verificar e-mail"}
          </button>
        </form>

        <div className="mt-4 flex flex-col items-center gap-2 text-sm">
          <button type="button" onClick={() => resend.mutate()} disabled={resend.isPending || cooldownLeft > 0} className="font-bold disabled:opacity-60" style={{ color: "var(--accent)" }}>
            {resend.isPending ? "Enviando…" : cooldownLeft > 0 ? `Reenviar código em ${cooldownLeft}s` : "Reenviar código"}
          </button>
          <button type="button" onClick={onLater} className="font-semibold" style={{ color: "var(--dim)" }}>
            Verificar depois
          </button>
        </div>
        <p className="mt-4 text-center text-xs" style={{ color: "var(--dim)" }}>
          Sem e-mail verificado, sua conta pode explorar e favoritar, mas não anuncia, não assina plano e não finaliza compras.
        </p>
      </div>
    </div>
  );
}

function ContaView({
  user,
  favoriteListings,
  onOpenListing,
  onGoAgenda,
  onGoAnunciar,
  onVerifyEmail,
  onLogout,
  loggingOut,
}: {
  user: NonNullable<CurrentUser>;
  favoriteListings: Listing[];
  onOpenListing: (id: number) => void;
  onGoAgenda: () => void;
  onGoAnunciar: () => void;
  onVerifyEmail: () => void;
  onLogout: () => void;
  loggingOut: boolean;
}) {
  return (
    <div className="pt-6">
      <h1 className="font-display text-3xl font-extrabold">Minha conta</h1>
      <div className="mt-5 rounded-3xl border p-5" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
        <div className="flex items-center gap-4">
          <span className="font-display flex h-14 w-14 items-center justify-center rounded-full text-2xl font-bold" style={{ background: "var(--sand)", color: "var(--accent)" }} aria-hidden="true">
            {displayName(user).charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="font-display text-xl font-bold leading-tight">{displayName(user)}</p>
            <p className="truncate text-sm" style={{ color: "var(--dim)" }}>{user.email}</p>
            {user.phone && <p className="text-sm" style={{ color: "var(--dim)" }}>{user.phone}</p>}
          </div>
          <span className="ml-auto shrink-0 rounded-full px-3 py-1 text-xs font-bold" style={{ background: "var(--sand)", color: "var(--text)" }}>
            {user.accountType === "empresa" ? "Conta empresa" : "Conta cliente"}
          </span>
        </div>
        {user.emailVerified ? (
          <p className="mt-4 flex items-center gap-2 rounded-2xl px-3 py-2 text-sm font-semibold" style={{ background: "var(--sand)" }}>
            <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ color: "var(--accent)" }}>
              <path d="m5 12.5 4.5 4.5L19 7.5" />
            </svg>
            E-mail verificado
            {user.emailVerifiedAt && (
              <span className="font-normal" style={{ color: "var(--dim)" }}>
                em {new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric" }).format(new Date(user.emailVerifiedAt))}
              </span>
            )}
          </p>
        ) : (
          <div className="mt-4 rounded-2xl px-3 py-3" style={{ background: "var(--sand)" }}>
            <p className="text-sm font-semibold">E-mail ainda não verificado</p>
            <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
              Confirme seu e-mail para anunciar, assinar planos e finalizar compras.
            </p>
            <button type="button" onClick={onVerifyEmail} className="mt-3 rounded-full px-5 py-2.5 text-sm font-bold" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
              Verificar e-mail
            </button>
          </div>
        )}
        <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button type="button" onClick={onGoAgenda} className="rounded-full border py-3 font-bold" style={{ borderColor: "var(--border)" }}>
            Minha agenda e pedidos
          </button>
          <button type="button" onClick={onGoAnunciar} className="rounded-full border py-3 font-bold" style={{ borderColor: "var(--border)" }}>
            {user.accountType === "empresa" ? "Anunciar meus serviços" : "Cadastrar minha empresa"}
          </button>
        </div>
        <button type="button" onClick={onLogout} disabled={loggingOut} className="mt-4 text-sm font-semibold disabled:opacity-60" style={{ color: "var(--accent)" }}>
          {loggingOut ? "Saindo…" : "Sair da conta"}
        </button>
      </div>

      <section aria-label="Meus favoritos" className="mt-8">
        <h2 className="font-display text-xl font-bold">Meus favoritos</h2>
        {favoriteListings.length === 0 && (
          <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
            Você ainda não salvou nenhum anúncio. Toque no coração de um anúncio para guardá-lo aqui.
          </p>
        )}
        <ul className="mt-3 space-y-3">
          {favoriteListings.map((l) => (
            <li key={l.id}>
              <button
                type="button"
                onClick={() => onOpenListing(l.id)}
                className="flex w-full items-center gap-4 rounded-3xl border p-3 text-left"
                style={{ background: "var(--surface)", borderColor: "var(--border)" }}
                aria-label={`Abrir favorito: ${l.title}`}
              >
                <ListingImage imageKey={l.imageKey} title={l.title} className="h-14 w-14 shrink-0 rounded-2xl" />
                <span className="min-w-0 flex-1">
                  <span className="font-display block truncate font-bold">{l.title}</span>
                  <span className="block truncate text-sm" style={{ color: "var(--dim)" }}>
                    {l.companyName} · {l.neighborhood ? `${l.neighborhood}, ` : ""}{l.city}
                  </span>
                </span>
                <span className="font-display shrink-0 font-bold">{brl.format(l.priceCents / 100)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/* --------------------------------- Agenda --------------------------------- */

function AgendaView({ onReview }: { onReview: (listingId: number) => void }) {
  const queryClient = useQueryClient();
  const myArea = useQuery({ queryKey: ["my-area"], queryFn: () => api.getMyArea({}) });
  const [error, setError] = useState("");
  const cancel = useMutation({
    mutationFn: (id: number) => api.cancelBooking({ id }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["my-area"] }),
    onError: (e) => setError(e instanceof Error ? e.message : "Não foi possível cancelar."),
  });
  const data: MyArea | undefined = myArea.data;

  return (
    <div className="pt-6">
      <h1 className="font-display text-3xl font-extrabold">Minha agenda</h1>
      {myArea.isPending && <p className="py-12 text-center" style={{ color: "var(--dim)" }}>Carregando…</p>}
      {data && data.bookings.length === 0 && data.orders.length === 0 && (
        <p className="py-12 text-center" style={{ color: "var(--dim)" }}>
          Você ainda não tem agendamentos nem pedidos. Ao fechar uma compra com data de evento, ela aparece aqui.
        </p>
      )}
      {error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--accent)" }}>{error}</p>}

      {data && data.bookings.length > 0 && (
        <section aria-label="Agendamentos" className="mt-6">
          <h2 className="font-display text-xl font-bold">Agendamentos</h2>
          <ul className="mt-3 space-y-3">
            {data.bookings.map((b) => (
              <li key={b.id} className="flex gap-4 rounded-3xl border p-4" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
                <ListingImage imageKey={b.imageKey} title={b.title} className="h-16 w-16 shrink-0 rounded-2xl" />
                <div className="min-w-0 flex-1">
                  <p className="font-display font-bold leading-snug">{b.title}</p>
                  <p className="text-sm" style={{ color: "var(--dim)" }}>
                    {b.companyName} · {formatDate(b.eventDate)} · às {b.startTime} · {b.guests} convidados
                  </p>
                  <p className="mt-1">
                    <span
                      className="rounded-full px-2.5 py-0.5 text-xs font-bold"
                      style={
                        b.status === "confirmado"
                          ? { background: "var(--sand)", color: "var(--text)" }
                          : { background: "var(--border)", color: "var(--dim)" }
                      }
                    >
                      {b.status === "confirmado" ? "Confirmado" : "Cancelado"}
                    </span>
                  </p>
                </div>
                {b.status === "confirmado" && (
                  <span className="flex h-fit flex-col items-end gap-1.5">
                    <button type="button" onClick={() => cancel.mutate(b.id)} disabled={cancel.isPending} className="text-sm font-semibold disabled:opacity-60" style={{ color: "var(--accent)" }}>
                      Cancelar
                    </button>
                    <button type="button" onClick={() => onReview(b.listingId)} className="text-sm font-semibold" style={{ color: "var(--dim)" }}>
                      Avaliar serviço
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data && data.orders.length > 0 && (
        <section aria-label="Pedidos" className="mt-8">
          <h2 className="font-display text-xl font-bold">Meus pedidos</h2>
          <ul className="mt-3 space-y-3">
            {data.orders.map((o) => (
              <li key={o.id} className="rounded-3xl border p-4" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-display font-bold">Pedido #{o.id}</p>
                  <p className="text-sm" style={{ color: "var(--dim)" }}>
                    {new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(o.createdAt))} ·{" "}
                    {o.paymentMethod === "pix" ? "Pix" : o.paymentMethod === "cartao" ? "Cartão" : "Boleto"} · Pago
                  </p>
                </div>
                <ul className="mt-2 space-y-1 text-sm" style={{ color: "var(--dim)" }}>
                  {o.items.map((item, idx) => (
                    <li key={idx} className="flex justify-between gap-3">
                      <span>{item.qty}× {item.title}{item.eventDate ? ` — ${formatDate(item.eventDate)}` : ""}</span>
                      <span>{brl.format((item.unitPriceCents * item.qty) / 100)}</span>
                    </li>
                  ))}
                </ul>
                <dl className="mt-3 space-y-1 border-t pt-2 text-sm" style={{ borderColor: "var(--border)" }}>
                  <div className="flex justify-between"><dt>Subtotal</dt><dd>{brl.format(o.subtotalCents / 100)}</dd></div>
                  {o.feeCents === 0 && o.subtotalCents > 0 ? (
                    <div className="flex justify-between font-semibold"><dt>Taxa de serviço</dt><dd>R$ 0,00 — sem taxa (plano)</dd></div>
                  ) : (
                    <div className="flex justify-between"><dt>Taxa de serviço (10% do total dos itens sem plano)</dt><dd>{brl.format(o.feeCents / 100)}</dd></div>
                  )}
                  <div className="flex justify-between font-bold"><dt>Total</dt><dd>{brl.format(o.totalCents / 100)}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/* ---------------------------------- Chat ---------------------------------- */

function ConversationsView({
  onOpenChat,
  onBrowse,
}: {
  onOpenChat: (c: { id: number; companyName: string; listingTitle: string | null }) => void;
  onBrowse: () => void;
}) {
  const convs = useQuery({ queryKey: ["conversations"], queryFn: () => api.getConversations({}) });
  const data: Conversations | undefined = convs.data;
  return (
    <div className="pt-6">
      <h1 className="font-display text-3xl font-extrabold">Conversas</h1>
      {convs.isPending && <p className="py-12 text-center" style={{ color: "var(--dim)" }}>Carregando…</p>}
      {data && data.conversations.length === 0 && (
        <div className="py-12 text-center">
          <p style={{ color: "var(--dim)" }}>
            Nenhuma conversa ainda. Abra um anúncio e toque em “Conversar com a empresa” para negociar direto com o fornecedor.
          </p>
          <button type="button" onClick={onBrowse} className="mt-4 rounded-full px-5 py-2.5 font-bold" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
            Explorar anúncios
          </button>
        </div>
      )}
      <ul className="mt-5 space-y-3">
        {(data?.conversations ?? []).map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => onOpenChat({ id: c.id, companyName: c.companyName, listingTitle: c.listingTitle })}
              className="flex w-full items-center gap-4 rounded-3xl border p-4 text-left"
              style={{ background: "var(--surface)", borderColor: "var(--border)" }}
              aria-label={`Abrir conversa com ${c.companyName}`}
            >
              <span className="font-display flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-lg font-bold" style={{ background: "var(--sand)", color: "var(--accent)" }} aria-hidden="true">
                {c.companyName.charAt(0)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-display block font-bold">{c.companyName}</span>
                {c.listingTitle && <span className="block truncate text-sm" style={{ color: "var(--accent)" }}>{c.listingTitle}</span>}
                {c.lastMessage && <span className="block truncate text-sm" style={{ color: "var(--dim)" }}>{c.lastMessage}</span>}
              </span>
              {c.lastAt && (
                <span className="shrink-0 text-xs" style={{ color: "var(--dim)" }}>
                  {new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" }).format(new Date(c.lastAt))}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ChatThread({
  conversationId,
  companyName,
  listingTitle,
  onBack,
}: {
  conversationId: number;
  companyName: string;
  listingTitle: string | null;
  onBack: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const messages = useQuery({
    queryKey: ["messages", conversationId],
    queryFn: () => api.getMessages({ conversationId }),
  });
  const send = useMutation({
    mutationFn: (text: string) => api.sendMessage({ conversationId, text }),
    onSuccess: () => {
      setDraft("");
      void queryClient.invalidateQueries({ queryKey: ["messages", conversationId] });
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Não foi possível enviar."),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) {
      setError("Escreva uma mensagem antes de enviar.");
      return;
    }
    setError("");
    send.mutate(text);
  };

  return (
    <div className="pt-4">
      <button type="button" onClick={onBack} className="font-semibold" style={{ color: "var(--accent)" }} aria-label="Voltar para as conversas">
        ← Conversas
      </button>
      <header className="mt-3 flex items-center gap-3">
        <span className="font-display flex h-11 w-11 items-center justify-center rounded-full text-lg font-bold" style={{ background: "var(--sand)", color: "var(--accent)" }} aria-hidden="true">
          {companyName.charAt(0)}
        </span>
        <div>
          <h1 className="font-display text-xl font-bold leading-tight">{companyName}</h1>
          {listingTitle && <p className="text-sm" style={{ color: "var(--dim)" }}>Sobre: {listingTitle}</p>}
        </div>
      </header>
      <p className="mt-2 text-xs" style={{ color: "var(--dim)" }}>Protótipo: as respostas da empresa são simuladas.</p>

      <div className="mt-4 space-y-2.5" aria-live="polite">
        {messages.isPending && <p style={{ color: "var(--dim)" }}>Carregando mensagens…</p>}
        {(messages.data?.messages ?? []).map((m) => (
          <div key={m.id} className={`flex ${m.sender === "eu" ? "justify-end" : "justify-start"}`}>
            <p
              className="max-w-[80%] rounded-3xl px-4 py-2.5 text-sm leading-relaxed"
              style={
                m.sender === "eu"
                  ? { background: "var(--accent)", color: "var(--accent-ink)", borderBottomRightRadius: "6px" }
                  : { background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)", borderBottomLeftRadius: "6px" }
              }
            >
              {m.text}
            </p>
          </div>
        ))}
      </div>

      <form onSubmit={submit} className="sticky bottom-20 mt-5 flex gap-2">
        <label className="sr-only" htmlFor="chat-input">Mensagem para {companyName}</label>
        <input
          id="chat-input"
          {...FIELDS.sendMessage.text}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Escreva sua mensagem…"
          className="flex-1 rounded-full border px-4 py-2.5"
          style={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text)" }}
        />
        <button type="submit" disabled={send.isPending} className="rounded-full px-5 font-bold disabled:opacity-60" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
          {send.isPending ? "…" : "Enviar"}
        </button>
      </form>
      {error && <p className="mt-2 text-sm font-medium" style={{ color: "var(--accent)" }}>{error}</p>}
    </div>
  );
}

/* -------------------------------- Anunciar -------------------------------- */

function AnunciarView({ companies }: { companies: Catalog["companies"] }) {
  const queryClient = useQueryClient();
  const plansQuery = useQuery({ queryKey: ["plans"], queryFn: () => api.getPlans({}) });
  const subsQuery = useQuery({ queryKey: ["subscriptions"], queryFn: () => api.getSubscriptions({}) });
  const plansData: PlansData | undefined = plansQuery.data;
  const subsData: SubscriptionsData | undefined = subsQuery.data;
  const [planCompanyId, setPlanCompanyId] = useState("");
  const [planKey, setPlanKey] = useState<"semestral" | "anual">("anual");
  const [planPayment, setPlanPayment] = useState<"pix" | "cartao">("pix");
  const [planMsg, setPlanMsg] = useState("");
  const [planSuccess, setPlanSuccess] = useState<{ companyName: string; plan: string; expiresAt: string; priceCents: number } | null>(null);
  const subscribe = useMutation({
    mutationFn: () =>
      api.subscribeToPlan({
        companyId: Number(planCompanyId),
        plan: planKey,
        paymentMethod: planPayment,
      }),
    onSuccess: (r) => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
      void queryClient.invalidateQueries({ queryKey: ["subscriptions"] });
      void queryClient.invalidateQueries({ queryKey: ["company-profile"] });
      setPlanSuccess({ companyName: r.companyName, plan: r.plan, expiresAt: r.expiresAt, priceCents: r.priceCents });
      setPlanMsg("");
    },
    onError: (e) => {
      setPlanSuccess(null);
      setPlanMsg(e instanceof Error ? e.message : "Não foi possível assinar o plano.");
    },
  });
  const submitPlan = (e: FormEvent) => {
    e.preventDefault();
    if (!planCompanyId) {
      setPlanMsg("Escolha a empresa que vai assinar o plano (cadastre uma no passo 1, se precisar).");
      setPlanSuccess(null);
      return;
    }
    setPlanMsg("");
    setPlanSuccess(null);
    subscribe.mutate();
  };
  const selectedPlanCompany = companies.find((c) => String(c.id) === planCompanyId);
  const [companyForm, setCompanyForm] = useState({ name: "", category: "espacos", city: "", neighborhood: "", cancellationPolicy: "", description: "" });
  const [companyMsg, setCompanyMsg] = useState("");
  const [listingForm, setListingForm] = useState({
    companyId: "",
    title: "",
    category: "espacos",
    kind: "aluguel",
    price: "",
    unit: "por dia",
    city: "",
    neighborhood: "",
    cancellationPolicy: "",
    description: "",
  });
  const [listingMsg, setListingMsg] = useState("");
  const [occasionSel, setOccasionSel] = useState<OccasionKey[]>([]);

  const register = useMutation({
    mutationFn: () =>
      api.registerCompany({
        name: companyForm.name,
        category: companyForm.category as ServiceCategory,
        city: companyForm.city,
        ...(companyForm.neighborhood.trim() ? { neighborhood: companyForm.neighborhood.trim() } : {}),
        ...(companyForm.cancellationPolicy.trim() ? { cancellationPolicy: companyForm.cancellationPolicy.trim() } : {}),
        description: companyForm.description,
      }),
    onSuccess: (r) => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      setCompanyMsg("Empresa cadastrada! Ela já pode anunciar abaixo e assinar um plano no passo 3.");
      setListingForm((f) => ({ ...f, companyId: String(r.id) }));
      setPlanCompanyId(String(r.id));
      setCompanyForm({ name: "", category: "espacos", city: "", neighborhood: "", cancellationPolicy: "", description: "" });
    },
    onError: (e) => setCompanyMsg(e instanceof Error ? e.message : "Não foi possível cadastrar a empresa."),
  });
  const create = useMutation({
    mutationFn: () =>
      api.createListing({
        companyId: Number(listingForm.companyId),
        title: listingForm.title,
        category: listingForm.category as ServiceCategory,
        kind: listingForm.kind as "aluguel" | "servico" | "venda",
        occasions: occasionSel,
        priceReais: Number(listingForm.price.replace(",", ".")),
        unit: listingForm.unit,
        city: listingForm.city,
        ...(listingForm.neighborhood.trim() ? { neighborhood: listingForm.neighborhood.trim() } : {}),
        ...(listingForm.cancellationPolicy.trim() ? { cancellationPolicy: listingForm.cancellationPolicy.trim() } : {}),
        description: listingForm.description,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      setListingMsg("Anúncio publicado! Veja na aba Início.");
      setListingForm((f) => ({ ...f, title: "", price: "", description: "" }));
      setOccasionSel([]);
    },
    onError: (e) => setListingMsg(e instanceof Error ? e.message : "Não foi possível publicar o anúncio."),
  });

  const inputCls = "mt-1 w-full rounded-xl border px-3 py-2.5";
  const inputStyle = { background: "var(--bg)", borderColor: "var(--border)", color: "var(--text)" } as const;

  const submitCompany = (e: FormEvent) => {
    e.preventDefault();
    if (!companyForm.name.trim() || !companyForm.city.trim() || companyForm.description.trim().length < 10) {
      setCompanyMsg("Preencha nome, cidade e uma descrição com pelo menos 10 caracteres.");
      return;
    }
    setCompanyMsg("");
    register.mutate();
  };
  const submitListing = (e: FormEvent) => {
    e.preventDefault();
    const price = Number(listingForm.price.replace(",", "."));
    if (!listingForm.companyId) {
      setListingMsg("Escolha a empresa dona do anúncio (cadastre uma acima, se precisar).");
      return;
    }
    if (listingForm.title.trim().length < 4 || !(price > 0) || listingForm.description.trim().length < 10 || !listingForm.city.trim()) {
      setListingMsg("Confira título (mín. 4 caracteres), preço maior que zero, cidade e descrição (mín. 10 caracteres).");
      return;
    }
    setListingMsg("");
    create.mutate();
  };

  return (
    <div className="pt-6">
      <h1 className="font-display text-3xl font-extrabold">Para empresas</h1>
      <p className="mt-1" style={{ color: "var(--dim)" }}>
        Cadastre sua empresa e anuncie espaços, serviços e equipamentos. Você escolhe como vender: no modelo por venda, a taxa de serviço é de 10% do total pago pelo cliente em cada contrato; com um plano semestral ou anual ativo, suas vendas ficam <strong style={{ color: "var(--text)" }}>sem taxa</strong> enquanto o plano estiver valendo.
      </p>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Modelos de venda">
        <div className="rounded-3xl border p-4" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
          <p className="font-display font-bold">Sem plano</p>
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>Taxa de 10% do total em cada venda fechada pelo app. Sem mensalidade e sem compromisso.</p>
        </div>
        <div className="rounded-3xl border p-4" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
          <p className="font-display flex flex-wrap items-center gap-2 font-bold">Semestral <span className="text-base">{brl.format(1997)}</span></p>
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>6 meses sem taxa nas suas vendas. Equivale a {brl.format(199700 / 6 / 100)} por mês.</p>
        </div>
        <div className="rounded-3xl border p-4" style={{ background: "var(--sand)", borderColor: "var(--accent)" }}>
          <p className="font-display flex flex-wrap items-center gap-2 font-bold">Anual <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: "var(--accent)", color: "var(--on-accent)" }}>Mais vantajoso</span> <span className="text-base">{brl.format(2997)}</span></p>
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>12 meses sem taxa nas suas vendas. Equivale a {brl.format(299700 / 12 / 100)} por mês — economiza {brl.format(997)} em relação a dois semestrais.</p>
        </div>
      </div>

      <form onSubmit={submitCompany} className="mt-6 rounded-3xl border p-5" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
        <h2 className="font-display text-xl font-bold">1 · Cadastrar empresa</h2>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-sm font-semibold">Nome da empresa</span>
            <input {...FIELDS.registerCompany.name} value={companyForm.name} onChange={(e) => setCompanyForm({ ...companyForm, name: e.target.value })} placeholder="Ex.: Festa Boa Locações" className={inputCls} style={inputStyle} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold">Cidade</span>
            <input {...FIELDS.registerCompany.city} value={companyForm.city} onChange={(e) => setCompanyForm({ ...companyForm, city: e.target.value })} placeholder="Ex.: Campinas, SP" className={inputCls} style={inputStyle} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold">Bairro (opcional)</span>
            <input {...FIELDS.registerCompany.neighborhood} value={companyForm.neighborhood} onChange={(e) => setCompanyForm({ ...companyForm, neighborhood: e.target.value })} placeholder="Ex.: Cambuí" className={inputCls} style={inputStyle} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold">Categoria principal</span>
            <select aria-label="Categoria principal da empresa" value={companyForm.category} onChange={(e) => setCompanyForm({ ...companyForm, category: e.target.value })} className={inputCls} style={inputStyle}>
              {SERVICE_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </select>
          </label>
          <label className="block sm:col-span-2">
            <span className="text-sm font-semibold">Descrição</span>
            <textarea {...FIELDS.registerCompany.description} value={companyForm.description} onChange={(e) => setCompanyForm({ ...companyForm, description: e.target.value })} placeholder="O que sua empresa oferece para eventos?" rows={3} className={inputCls} style={inputStyle} />
          </label>
          <label className="block sm:col-span-2">
            <span className="text-sm font-semibold">Política de cancelamento (opcional)</span>
            <textarea {...FIELDS.registerCompany.cancellationPolicy} value={companyForm.cancellationPolicy} onChange={(e) => setCompanyForm({ ...companyForm, cancellationPolicy: e.target.value })} placeholder="Ex.: Cancelamento grátis até 15 dias antes do evento; depois, reembolso de 50%." rows={2} className={inputCls} style={inputStyle} />
          </label>
        </div>
        {companyMsg && <p className="mt-3 text-sm font-medium" style={{ color: "var(--accent)" }}>{companyMsg}</p>}
        <button type="submit" disabled={register.isPending} className="mt-4 rounded-full px-6 py-3 font-bold disabled:opacity-60" style={{ background: "var(--accent)", color: "var(--on-accent)" }}>
          {register.isPending ? "Cadastrando…" : "Cadastrar empresa"}
        </button>
      </form>

      <form onSubmit={submitListing} className="mt-6 rounded-3xl border p-5" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
        <h2 className="font-display text-xl font-bold">2 · Publicar anúncio</h2>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-sm font-semibold">Empresa</span>
            <select aria-label="Empresa do anúncio" value={listingForm.companyId} onChange={(e) => setListingForm({ ...listingForm, companyId: e.target.value })} className={inputCls} style={inputStyle}>
              <option value="">Selecione…</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold">Título do anúncio</span>
            <input {...FIELDS.createListing.title} value={listingForm.title} onChange={(e) => setListingForm({ ...listingForm, title: e.target.value })} placeholder="Ex.: Chácara com piscina para 80 pessoas" className={inputCls} style={inputStyle} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold">Categoria</span>
            <select aria-label="Categoria do anúncio" value={listingForm.category} onChange={(e) => setListingForm({ ...listingForm, category: e.target.value })} className={inputCls} style={inputStyle}>
              {SERVICE_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold">Tipo</span>
            <select aria-label="Tipo do anúncio" value={listingForm.kind} onChange={(e) => setListingForm({ ...listingForm, kind: e.target.value })} className={inputCls} style={inputStyle}>
              <option value="aluguel">Aluguel</option>
              <option value="servico">Serviço</option>
              <option value="venda">Venda de equipamento</option>
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold">Preço (R$)</span>
            <input {...FIELDS.createListing.priceReais} inputMode="decimal" value={listingForm.price} onChange={(e) => setListingForm({ ...listingForm, price: e.target.value })} placeholder="Ex.: 1500" className={inputCls} style={inputStyle} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold">Cobrança</span>
            <select aria-label="Unidade de cobrança" value={listingForm.unit} onChange={(e) => setListingForm({ ...listingForm, unit: e.target.value })} className={inputCls} style={inputStyle}>
              <option value="por dia">por dia</option>
              <option value="por evento">por evento</option>
              <option value="por festa">por festa</option>
              <option value="por pessoa">por pessoa</option>
              <option value="unidade">unidade (venda)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold">Cidade</span>
            <input {...FIELDS.createListing.city} value={listingForm.city} onChange={(e) => setListingForm({ ...listingForm, city: e.target.value })} placeholder="Ex.: Campinas, SP" className={inputCls} style={inputStyle} />
          </label>
          <label className="block">
            <span className="text-sm font-semibold">Bairro (opcional)</span>
            <input {...FIELDS.createListing.neighborhood} value={listingForm.neighborhood} onChange={(e) => setListingForm({ ...listingForm, neighborhood: e.target.value })} placeholder="Ex.: Cambuí" className={inputCls} style={inputStyle} />
          </label>
          <label className="block sm:col-span-2">
            <span className="text-sm font-semibold">Descrição</span>
            <textarea {...FIELDS.createListing.description} value={listingForm.description} onChange={(e) => setListingForm({ ...listingForm, description: e.target.value })} placeholder="Detalhes, o que está incluso, capacidade, regras…" rows={3} className={inputCls} style={inputStyle} />
          </label>
          <label className="block sm:col-span-2">
            <span className="text-sm font-semibold">Política de cancelamento deste anúncio (opcional)</span>
            <textarea {...FIELDS.createListing.cancellationPolicy} value={listingForm.cancellationPolicy} onChange={(e) => setListingForm({ ...listingForm, cancellationPolicy: e.target.value })} placeholder="Se ficar vazio, vale a política da empresa." rows={2} className={inputCls} style={inputStyle} />
          </label>
        </div>
        <fieldset className="mt-4">
          <legend className="text-sm font-semibold">Tipos de evento que este anúncio atende</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {OCCASIONS.map((o) => {
              const checked = occasionSel.includes(o.key);
              return (
                <label
                  key={o.key}
                  className="flex cursor-pointer items-center gap-2 rounded-full border px-3 py-2 text-sm font-semibold"
                  style={checked ? { borderColor: "var(--accent)", color: "var(--accent)" } : { borderColor: "var(--border)" }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setOccasionSel((sel) => (checked ? sel.filter((k) => k !== o.key) : [...sel, o.key]))
                    }
                  />
                  {o.label}
                </label>
              );
            })}
          </div>
        </fieldset>
        {listingMsg && <p className="mt-3 text-sm font-medium" style={{ color: "var(--accent)" }}>{listingMsg}</p>}
        <button type="submit" disabled={create.isPending} className="mt-4 rounded-full px-6 py-3 font-bold disabled:opacity-60" style={{ background: "var(--accent)", color: "var(--on-accent)" }}>
          {create.isPending ? "Publicando…" : "Publicar anúncio"}
        </button>
      </form>

      <form onSubmit={submitPlan} className="mt-6 rounded-3xl border p-5" style={{ background: "var(--surface)", borderColor: "var(--border)" }} aria-label="Planos sem taxa para empresas">
        <h2 className="font-display text-xl font-bold">3 · Planos sem taxa</h2>
        <p className="mt-1 text-sm leading-relaxed" style={{ color: "var(--dim)" }}>
          Assine um plano e, enquanto ele estiver ativo, <strong style={{ color: "var(--text)" }}>não existe taxa de serviço</strong> nas vendas da sua empresa: o cliente paga só o valor dos seus anúncios. Sem plano, vale a taxa de 10% do total em cada venda. Se você renovar com um plano ainda ativo, a nova vigência soma a partir do vencimento atual.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Escolher plano">
          {(plansData?.plans ?? [
            { key: "semestral" as const, label: "Semestral", months: 6, priceCents: 199700, monthlyCents: 33283 },
            { key: "anual" as const, label: "Anual", months: 12, priceCents: 299700, monthlyCents: 24975 },
          ]).map((p) => {
            const selected = planKey === p.key;
            return (
              <label
                key={p.key}
                className="relative cursor-pointer rounded-3xl border p-4"
                style={
                  selected
                    ? { borderColor: "var(--accent)", background: "var(--sand)" }
                    : { borderColor: "var(--border)", background: "var(--surface)" }
                }
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="plano"
                      value={p.key}
                      checked={selected}
                      onChange={() => setPlanKey(p.key)}
                      aria-label={`Plano ${p.label} por ${brl.format(p.priceCents / 100)}`}
                    />
                    <span className="font-display text-lg font-bold">{p.label}</span>
                  </span>
                  {p.key === "anual" && (
                    <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: "var(--accent)", color: "var(--on-accent)" }}>
                      Mais vantajoso
                    </span>
                  )}
                </span>
                <span className="font-display mt-2 block text-3xl font-extrabold">{brl.format(p.priceCents / 100)}</span>
                <span className="mt-0.5 block text-sm" style={{ color: "var(--dim)" }}>
                  {p.months} meses sem taxa · equivale a {brl.format(p.monthlyCents / 100)} por mês
                </span>
                <span className="mt-2 block text-sm" style={{ color: "var(--dim)" }}>
                  {p.key === "anual"
                    ? "Economiza R$ 997,00 em relação a dois planos semestrais seguidos."
                    : "Ideal para testar: meio ano vendendo sem a taxa de 10%."}
                </span>
                <span className="mt-2 flex flex-wrap gap-1.5">
                  <NoFeeBadge />
                  <span className="inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
                    Vendas ilimitadas sem taxa no período
                  </span>
                </span>
              </label>
            );
          })}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-sm font-semibold">Empresa que vai assinar</span>
            <select aria-label="Empresa que vai assinar o plano" value={planCompanyId} onChange={(e) => { setPlanCompanyId(e.target.value); setPlanSuccess(null); setPlanMsg(""); }} className={inputCls} style={inputStyle}>
              <option value="">Selecione…</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.hasActivePlan ? ` — plano ${PLAN_LABEL[c.plan] ?? c.plan} até ${formatExpiry(c.planExpiresAt)}` : " — sem plano"}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend className="text-sm font-semibold">Pagamento do plano (simulado no protótipo)</legend>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {(
                [
                  { key: "pix", label: "Pix" },
                  { key: "cartao", label: "Cartão de crédito" },
                ] as const
              ).map((opt) => (
                <label key={opt.key} className="flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5" style={{ borderColor: planPayment === opt.key ? "var(--accent)" : "var(--border)" }}>
                  <input type="radio" name="pagamento-plano" value={opt.key} checked={planPayment === opt.key} onChange={() => setPlanPayment(opt.key)} />
                  <span className="text-sm font-semibold">{opt.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        {selectedPlanCompany && (
          <p className="mt-3 rounded-2xl px-3 py-2 text-sm" style={{ background: "var(--sand)" }} aria-live="polite">
            {selectedPlanCompany.hasActivePlan ? (
              <>Status atual: <strong>{selectedPlanCompany.name}</strong> já tem o Plano {PLAN_LABEL[selectedPlanCompany.plan] ?? selectedPlanCompany.plan} ativo até {formatExpiry(selectedPlanCompany.planExpiresAt)}. Assinar de novo estende a vigência a partir dessa data, sem perder dias já pagos.</>
            ) : (
              <>Status atual: <strong>{selectedPlanCompany.name}</strong> está sem plano — hoje as vendas dela têm a taxa de 10% do total. Ao assinar, a taxa zera na hora para os novos pedidos.</>
            )}
          </p>
        )}

        {planMsg && <p className="mt-3 text-sm font-medium" style={{ color: "var(--accent)" }}>{planMsg}</p>}
        {planSuccess && (
          <p className="mt-3 rounded-2xl px-3 py-2 text-sm font-semibold" style={{ background: "var(--sand)" }} role="status">
            Plano {PLAN_LABEL[planSuccess.plan] ?? planSuccess.plan} ativado para {planSuccess.companyName}: {brl.format(planSuccess.priceCents / 100)} (pagamento simulado). Sem taxa nas vendas até {formatExpiry(planSuccess.expiresAt)}. Confira o selo “Sem taxa” nos anúncios e o R$ 0 de taxa no carrinho.
          </p>
        )}
        <button type="submit" disabled={subscribe.isPending} className="mt-4 rounded-full px-6 py-3 font-bold disabled:opacity-60" style={{ background: "var(--accent)", color: "var(--on-accent)" }}>
          {subscribe.isPending ? "Ativando plano…" : `Assinar plano ${PLAN_LABEL[planKey] ?? planKey} por ${brl.format((planKey === "anual" ? 299700 : 199700) / 100)}`}
        </button>
        <p className="mt-2 text-xs" style={{ color: "var(--dim)" }}>Protótipo: nenhum valor real é cobrado. Boleto não é aceito — só Pix ou cartão de crédito, como no checkout.</p>
      </form>

      <section aria-label="Status dos planos das empresas" className="mt-6 rounded-3xl border p-5" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
        <h2 className="font-display text-xl font-bold">Status dos planos</h2>
        {companies.length === 0 && (
          <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>Nenhuma empresa cadastrada ainda. Cadastre no passo 1 para assinar um plano.</p>
        )}
        <ul className="mt-3 space-y-2">
          {companies.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-2xl border px-3 py-2.5" style={{ borderColor: "var(--border)" }}>
              <span className="font-display min-w-0 flex-1 truncate font-bold">{c.name}</span>
              {c.hasActivePlan ? (
                <>
                  <PlanBadge plan={c.plan} />
                  <span className="text-sm" style={{ color: "var(--dim)" }}>válido até {formatExpiry(c.planExpiresAt)} · taxa R$ 0 nas vendas</span>
                </>
              ) : (
                <span className="text-sm" style={{ color: "var(--dim)" }}>Sem plano · taxa de 10% do total por venda</span>
              )}
            </li>
          ))}
        </ul>
        {(subsData?.subscriptions.length ?? 0) > 0 && (
          <>
            <h3 className="font-display mt-5 font-bold">Assinaturas recentes</h3>
            <ul className="mt-2 space-y-1.5 text-sm" style={{ color: "var(--dim)" }}>
              {(subsData?.subscriptions ?? []).slice(0, 8).map((s) => (
                <li key={s.id} className="flex flex-wrap justify-between gap-2">
                  <span>{s.companyName} · Plano {PLAN_LABEL[s.plan] ?? s.plan} · {s.paymentMethod === "pix" ? "Pix" : "Cartão"}</span>
                  <span>{brl.format(s.priceCents / 100)} · até {formatExpiry(s.expiresAt)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

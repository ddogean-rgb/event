/**
 * ============================================================================
 * DEMO DATA SEED — "event" marketplace
 * ============================================================================
 * ⚠️  DEMO DATA — do not run in production unless you intentionally want the
 *     demo catalog. Production starts with ZERO demo data: real companies
 *     register and build their own portfolio inside the app.
 *
 * What this file does
 * -------------------
 * Recreates, in Postgres, the exact demo catalog that the prototype's
 * `seedCatalog` action (server/src/actions.ts in the extracted prototype,
 * `~/workspace/event-real/.extracted/`) inserted into SQLite: 17 companies,
 * 21 listings and 19 reviews, all in Campinas / Valinhos / São Paulo (SP).
 * The prototype's three phases are collapsed into a single insert of the
 * FINAL (enriched) values:
 *   - neighbourhood + latitude/longitude (degrees in the DB; the
 *     prototype stored integer micro-degrees) from the prototype's
 *     NEIGHBORHOODS map (one listing-level override, see listing #2);
 *   - photo galleries (comma-separated image keys);
 *   - cancellation policies per category (espacos / buffet / equipamentos,
 *     plus a default policy);
 *   - `verified` badge for demo companies with reviewsCount >= 150;
 *   - 19 demo reviews, with createdAt = seed time minus N days.
 *
 * It does NOT seed anything else. The prototype's seedCatalog also seeds
 * nothing else: no availability blocks, no favorites, no bookings, no cart
 * items, no orders, no conversations/messages, no users/sessions and no
 * subscriptions. (The 5 canned chat replies — COMPANY_REPLIES — are runtime
 * constants in the server code, not seeded rows.) All demo companies have
 * plan "none" and no subscription.
 *
 * IDs and coexistence with pre-existing data
 * ------------------------------------------
 * The prototype uses integer auto-increment ids. This seed inserts the same
 * explicit ids (companies 1–17, listings 1–21, reviews 1–19, in prototype
 * insertion order) so deep links stay stable, then resets each table's
 * sequence to MAX(id) so later real inserts continue after the demo rows.
 * Re-running the seed is a no-op: inserts use ON CONFLICT (id) DO NOTHING.
 *
 * The live Supabase project already contains data from an earlier attempt
 * (3 listings, 1 supplier profile — see SEED_DECISION.md). This seed NEVER
 * deletes or overwrites those rows:
 *   - Before inserting, it aborts if any demo id already exists with a
 *     different name/title — so it can never silently attach demo listings
 *     or demo reviews to a pre-existing row that happens to hold the same
 *     id. If that happens, run the seed against a fresh schema, or ask the
 *     coordinator to reconcile the ids first.
 *   - `--reset` / `--remove` delete ONLY rows the seed itself created,
 *     matched by the seed's own id AND demo name/title/author/comment.
 *     They never run a blanket DELETE FROM any table.
 *
 * How it is invoked — READ THIS
 * -----------------------------
 * 1. Standalone script (the intended path):
 *      bun run src/seed.ts --demo            # insert demo catalog (idempotent)
 *      bun run src/seed.ts --demo --reset    # delete demo rows, then re-insert
 *      bun run src/seed.ts --demo --remove   # delete demo rows only, no insert
 *      bun run src/seed.ts                   # refuses; prints this guidance
 *    The script refuses to run without the explicit `--demo` flag, prints
 *    the DEMO warning on every run, and has no import-time side effects.
 * 2. Server action: `src/actions.ts` also imports the exported
 *    `seedCatalog()` below and exposes it as an action (added by the Backend
 *    builder, mirroring the prototype, which seeded on app mount). The
 *    `--demo` CLI gate does NOT cover that path — the action can seed
 *    without the flag. That wiring predates this file's CLI contract and
 *    is flagged as an open decision in SEED_DECISION.md: the recommended
 *    launch posture is to REMOVE the action from the production API so the
 *    seed can only ever run from this script, by an operator, with --demo.
 *    This file itself never runs automatically and is not called by index.ts.
 *
 * Database: uses DATABASE_URL through ./db (`getDb()` — the same db module
 * the server uses). No other env vars, no other credentials.
 *
 * See SEED_DECISION.md for the launch decision (Option A: never run this
 * in production) and the open assumptions.
 */

import { and, eq, inArray, sql } from "drizzle-orm";
import { closeDb, getDb, type Db } from "./db";
import { companies, listings, reviews } from "./schema";

const DEMO_WARNING =
  "⚠️  DEMO DATA — do not run in production unless you intentionally want the demo catalog.";

// ---------------------------------------------------------------------------
// Cancellation policies (prototype seedCatalog, enrichment phase)
// ---------------------------------------------------------------------------

const POLICY_ESPACOS =
  "Cancelamento grátis até 30 dias antes do evento. Entre 29 e 15 dias, reembolso de 50%. Com menos de 15 dias, sem reembolso — mas você pode remarcar uma vez sem custo.";
const POLICY_BUFFET =
  "Cancelamento grátis até 15 dias antes do evento. Entre 14 e 7 dias, reembolso de 50%. Com menos de 7 dias, o sinal fica retido.";
const POLICY_EQUIPAMENTOS =
  "Cancelamento grátis até 7 dias antes do evento. Depois disso, taxa de 20% do valor do aluguel.";
const POLICY_DEFAULT =
  "Cancelamento grátis até 7 dias antes do evento. Entre 6 e 3 dias, reembolso de 50%. Com menos de 3 dias, sem reembolso.";

// The prototype (and the Postgres schema) store verified/featured as
// INTEGER 0/1, not boolean. If the schema ever changes them to boolean,
// change these two constants to true/false.
const YES = 1;
const NO = 0;

// Neighbourhood centres, integer micro-degrees (prototype NEIGHBORHOODS).
// Stored in the DB as latitude/longitude in DEGREES (live columns are
// double precision) — the seed divides by 1e6 on insert.
// "Centro" appears twice with different coordinates: Valinhos (-22.96923,
// -46.99736) and Campinas (-22.90633, -47.05979, Prime Cerimonial only).
const LOC = {
  cambui: { neighborhood: "Cambuí", lat: -22891730, lng: -47052570 },
  capuava: { neighborhood: "Capuava", lat: -22956200, lng: -46989530 },
  centroValinhos: { neighborhood: "Centro", lat: -22969230, lng: -46997360 },
  taquaral: { neighborhood: "Taquaral", lat: -22885080, lng: -47054980 },
  pinheiros: { neighborhood: "Pinheiros", lat: -23561720, lng: -46686170 },
  guanabara: { neighborhood: "Guanabara", lat: -22889000, lng: -47067820 },
  moema: { neighborhood: "Moema", lat: -23606050, lng: -46663670 },
  baraoGeraldo: { neighborhood: "Barão Geraldo", lat: -22834010, lng: -47079360 },
  centroCampinas: { neighborhood: "Centro", lat: -22906330, lng: -47059790 },
} as const;

// Timestamps: companies use bigint milliseconds since epoch (NOW);
// listings/reviews use timestamptz (new Date(...)) — see schema.ts.
const NOW = Date.now();
const DAY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Companies — 17 (prototype seedCatalog phase 1: 8, phase 2: 9)
// Final values include the enrichment phase: neighbourhood, verified badge
// (demo companies with reviewsCount >= 150), cancellation policy.
// plan is "none" for every demo company; no subscriptions are seeded.
// ---------------------------------------------------------------------------

const DEMO_COMPANIES: Array<typeof companies.$inferInsert> = [
  { id: 1, name: "Espaço Girassol", category: "espacos", city: "Campinas, SP", neighborhood: LOC.cambui.neighborhood, verified: YES, cancellationPolicy: POLICY_ESPACOS, description: "Salões e espaços para casamentos, aniversários e eventos corporativos.", ratingX10: 49, reviewsCount: 214, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 2, name: "Chácara Recanto Verde", category: "espacos", city: "Valinhos, SP", neighborhood: LOC.capuava.neighborhood, verified: YES, cancellationPolicy: POLICY_ESPACOS, description: "Chácaras com piscina e área verde para festas ao ar livre.", ratingX10: 48, reviewsCount: 167, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 3, name: "Sabor & Festa Buffet", category: "buffet", city: "Campinas, SP", neighborhood: LOC.taquaral.neighborhood, verified: YES, cancellationPolicy: POLICY_BUFFET, description: "Buffet completo com equipe própria para eventos de 50 a 500 convidados.", ratingX10: 49, reviewsCount: 302, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 4, name: "SomPrime Locações", category: "equipamentos", city: "São Paulo, SP", neighborhood: LOC.pinheiros.neighborhood, verified: NO, cancellationPolicy: POLICY_EQUIPAMENTOS, description: "Som, iluminação e DJ para festas e eventos corporativos.", ratingX10: 47, reviewsCount: 98, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 5, name: "Diversão Kids", category: "brinquedos", city: "Campinas, SP", neighborhood: LOC.guanabara.neighborhood, verified: YES, cancellationPolicy: POLICY_DEFAULT, description: "Brinquedos infláveis e recreação para festas infantis.", ratingX10: 48, reviewsCount: 256, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 6, name: "Mesa Posta Locações", category: "equipamentos", city: "Valinhos, SP", neighborhood: LOC.centroValinhos.neighborhood, verified: NO, cancellationPolicy: POLICY_EQUIPAMENTOS, description: "Mesas, cadeiras, toalhas e utensílios para o seu evento.", ratingX10: 46, reviewsCount: 73, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 7, name: "Doce Encanto Decorações", category: "decoracao", city: "Campinas, SP", neighborhood: LOC.cambui.neighborhood, verified: YES, cancellationPolicy: POLICY_DEFAULT, description: "Decoração temática completa para festas infantis e aniversários.", ratingX10: 49, reviewsCount: 189, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 8, name: "ÁudioMax Equipamentos", category: "equipamentos", city: "São Paulo, SP", neighborhood: LOC.moema.neighborhood, verified: NO, cancellationPolicy: POLICY_EQUIPAMENTOS, description: "Compra e venda de equipamentos de som e iluminação novos e usados.", ratingX10: 47, reviewsCount: 41, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 9, name: "Açúcar & Arte Confeitaria", category: "confeitaria", city: "Campinas, SP", neighborhood: LOC.cambui.neighborhood, verified: YES, cancellationPolicy: POLICY_DEFAULT, description: "Bolos personalizados e doces finos para casamentos, aniversários e formaturas.", ratingX10: 49, reviewsCount: 176, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 10, name: "BarPrime Drinks", category: "bebidas", city: "Campinas, SP", neighborhood: LOC.taquaral.neighborhood, verified: NO, cancellationPolicy: POLICY_DEFAULT, description: "Open bar e coquetelaria com bartenders para festas e eventos corporativos.", ratingX10: 48, reviewsCount: 92, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 11, name: "ClickFest Foto e Filme", category: "fotografia", city: "São Paulo, SP", neighborhood: LOC.pinheiros.neighborhood, verified: YES, cancellationPolicy: POLICY_DEFAULT, description: "Fotografia e filmagem de casamentos, aniversários e eventos corporativos.", ratingX10: 49, reviewsCount: 231, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 12, name: "Vibe Ao Vivo Shows", category: "musica", city: "Campinas, SP", neighborhood: LOC.baraoGeraldo.neighborhood, verified: NO, cancellationPolicy: POLICY_DEFAULT, description: "Bandas, DJs e shows ao vivo para todos os tipos de festa.", ratingX10: 47, reviewsCount: 118, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 13, name: "Studio Glam Beleza", category: "beleza", city: "Campinas, SP", neighborhood: LOC.cambui.neighborhood, verified: YES, cancellationPolicy: POLICY_DEFAULT, description: "Maquiagem, penteado e produção de noivas, debutantes e formandas.", ratingX10: 49, reviewsCount: 264, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 14, name: "Prime Cerimonial", category: "cerimonial", city: "Campinas, SP", neighborhood: LOC.centroCampinas.neighborhood, verified: NO, cancellationPolicy: POLICY_DEFAULT, description: "Assessoria e cerimonial completo: planejamento, fornecedores e dia do evento.", ratingX10: 48, reviewsCount: 87, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 15, name: "Flor & Cia", category: "flores", city: "Valinhos, SP", neighborhood: LOC.capuava.neighborhood, verified: NO, cancellationPolicy: POLICY_DEFAULT, description: "Buquês, arranjos e decoração floral para casamentos e festas.", ratingX10: 48, reviewsCount: 64, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 16, name: "Prime Transportes de Eventos", category: "transporte", city: "São Paulo, SP", neighborhood: LOC.moema.neighborhood, verified: NO, cancellationPolicy: POLICY_DEFAULT, description: "Carro de noiva, vans e transporte de convidados com motorista.", ratingX10: 47, reviewsCount: 53, plan: "none", planExpiresAt: null, createdAt: NOW },
  { id: 17, name: "Apoio Total Eventos", category: "apoio", city: "Campinas, SP", neighborhood: LOC.guanabara.neighborhood, verified: NO, cancellationPolicy: POLICY_DEFAULT, description: "Segurança, recepção, limpeza pós-festa e equipe de apoio para eventos.", ratingX10: 46, reviewsCount: 39, plan: "none", planExpiresAt: null, createdAt: NOW },
];

// ---------------------------------------------------------------------------
// Listings — 21 (prototype phase 1: 9, phase 2: 12)
// Final values include the enrichment phase: neighbourhood + latitude/
// longitude (degrees), gallery (comma-separated image keys), cancellation
// policy.
// NOTE on listing #2: the prototype's NEIGHBORHOODS map has a listing-level
// override for "Chácara Recanto Verde|Chácara com piscina e deck amplo"
// (Centro/Valinhos), while the company itself is Capuava. Listing #3
// (same company, toboágua) uses the company-level Capuava.
// Image keys ("salao", "chacara", ...) are keys into the prototype client's
// IMAGES map, not URLs — the production app must resolve them.
// ---------------------------------------------------------------------------

const DEMO_LISTINGS: Array<typeof listings.$inferInsert> = [
  { id: 1, companyId: 1, title: "Salão Cristal com cortina de luzes", category: "espacos", kind: "aluguel", priceCents: 480000, unit: "por dia", city: "Campinas, SP", neighborhood: LOC.cambui.neighborhood, latitude: LOC.cambui.lat / 1e6, longitude: LOC.cambui.lng / 1e6, imageKey: "salao", gallery: "salao2,salao3", cancellationPolicy: POLICY_ESPACOS, description: "Salão climatizado para até 300 convidados, com cortina de luzes, palco, cozinha industrial e estacionamento próprio.", occasions: "casamento,aniversario,debutante,formatura,corporativo", featured: YES, createdAt: new Date(NOW) },
  { id: 2, companyId: 2, title: "Chácara com piscina e deck amplo", category: "espacos", kind: "aluguel", priceCents: 290000, unit: "por dia", city: "Valinhos, SP", neighborhood: LOC.centroValinhos.neighborhood, latitude: LOC.centroValinhos.lat / 1e6, longitude: LOC.centroValinhos.lng / 1e6, imageKey: "chacara", gallery: "chacara3", cancellationPolicy: POLICY_ESPACOS, description: "Chácara com piscina, deck de madeira, área coberta para 120 convidados, churrasqueira e salão de jogos.", occasions: "casamento,aniversario,infantil,confraternizacao", featured: YES, createdAt: new Date(NOW) },
  { id: 3, companyId: 2, title: "Chácara com toboágua e piscina infantil", category: "espacos", kind: "aluguel", priceCents: 220000, unit: "por dia", city: "Valinhos, SP", neighborhood: LOC.capuava.neighborhood, latitude: LOC.capuava.lat / 1e6, longitude: LOC.capuava.lng / 1e6, imageKey: "chacara2", gallery: "chacara3", cancellationPolicy: POLICY_ESPACOS, description: "Piscina com toboágua, piscina infantil, gramado amplo e área gourmet. Ideal para aniversários e confraternizações.", occasions: "infantil,aniversario,confraternizacao", featured: NO, createdAt: new Date(NOW) },
  { id: 4, companyId: 3, title: "Buffet completo — cardápio festa", category: "buffet", kind: "servico", priceCents: 8900, unit: "por pessoa", city: "Campinas, SP", neighborhood: LOC.taquaral.neighborhood, latitude: LOC.taquaral.lat / 1e6, longitude: LOC.taquaral.lng / 1e6, imageKey: "buffet", gallery: "buffet2", cancellationPolicy: POLICY_BUFFET, description: "Entradas, prato principal, sobremesa, bebidas não alcoólicas e equipe completa de garçons e cozinha. Mínimo de 50 convidados.", occasions: "casamento,aniversario,debutante,formatura,corporativo", featured: YES, createdAt: new Date(NOW) },
  { id: 5, companyId: 4, title: "Kit som e iluminação com DJ", category: "equipamentos", kind: "aluguel", priceCents: 145000, unit: "por evento", city: "São Paulo, SP", neighborhood: LOC.pinheiros.neighborhood, latitude: LOC.pinheiros.lat / 1e6, longitude: LOC.pinheiros.lng / 1e6, imageKey: "som", gallery: "", cancellationPolicy: POLICY_EQUIPAMENTOS, description: "Som profissional para até 500 pessoas, iluminação de pista, máquina de fumaça e DJ por 5 horas.", occasions: "casamento,aniversario,debutante,formatura,corporativo,confraternizacao", featured: NO, createdAt: new Date(NOW) },
  { id: 6, companyId: 5, title: "Pula-pula inflável gigante 5×5 m", category: "brinquedos", kind: "aluguel", priceCents: 38000, unit: "por dia", city: "Campinas, SP", neighborhood: LOC.guanabara.neighborhood, latitude: LOC.guanabara.lat / 1e6, longitude: LOC.guanabara.lng / 1e6, imageKey: "pula-pula", gallery: "", cancellationPolicy: POLICY_DEFAULT, description: "Castelo inflável gigante com monitor incluso. Montagem e desmontagem por nossa conta.", occasions: "infantil,aniversario", featured: NO, createdAt: new Date(NOW) },
  { id: 7, companyId: 6, title: "Mesas e cadeiras para 100 convidados", category: "equipamentos", kind: "aluguel", priceCents: 65000, unit: "por evento", city: "Valinhos, SP", neighborhood: LOC.centroValinhos.neighborhood, latitude: LOC.centroValinhos.lat / 1e6, longitude: LOC.centroValinhos.lng / 1e6, imageKey: "mesas", gallery: "", cancellationPolicy: POLICY_EQUIPAMENTOS, description: "25 mesas redondas com toalhas e 100 cadeiras. Entrega, montagem e retirada inclusas.", occasions: "casamento,aniversario,formatura,corporativo,confraternizacao", featured: NO, createdAt: new Date(NOW) },
  { id: 8, companyId: 7, title: "Decoração completa de festa infantil", category: "decoracao", kind: "servico", priceCents: 189000, unit: "por festa", city: "Campinas, SP", neighborhood: LOC.cambui.neighborhood, latitude: LOC.cambui.lat / 1e6, longitude: LOC.cambui.lng / 1e6, imageKey: "decoracao", gallery: "decoracao2", cancellationPolicy: POLICY_DEFAULT, description: "Painel temático, arco de balões, mesa de doces decorada e lembrancinhas personalizadas. Tema à sua escolha.", occasions: "infantil,aniversario,cha-bebe", featured: NO, createdAt: new Date(NOW) },
  { id: 9, companyId: 8, title: "Caixa de som ativa profissional 15\" — usada", category: "equipamentos", kind: "venda", priceCents: 239900, unit: "unidade", city: "São Paulo, SP", neighborhood: LOC.moema.neighborhood, latitude: LOC.moema.lat / 1e6, longitude: LOC.moema.lng / 1e6, imageKey: "caixa-som", gallery: "", cancellationPolicy: POLICY_EQUIPAMENTOS, description: "Caixa ativa de 15 polegadas, pouco uso, revisada e com garantia de 3 meses da loja. Venda direta pela ÁudioMax.", occasions: "casamento,aniversario,corporativo,confraternizacao", featured: NO, createdAt: new Date(NOW) },
  { id: 10, companyId: 9, title: "Bolo de casamento de 3 andares personalizado", category: "confeitaria", kind: "servico", priceCents: 189000, unit: "por bolo", city: "Campinas, SP", neighborhood: LOC.cambui.neighborhood, latitude: LOC.cambui.lat / 1e6, longitude: LOC.cambui.lng / 1e6, imageKey: null, gallery: "", cancellationPolicy: POLICY_DEFAULT, description: "Bolo cenográfico e comestível de 3 andares, sabores e decoração à sua escolha, com degustação prévia para o casal.", occasions: "casamento,debutante,aniversario", featured: NO, createdAt: new Date(NOW) },
  { id: 11, companyId: 9, title: "Doces finos — cento (brigadeiro gourmet, beijinho e mais)", category: "confeitaria", kind: "servico", priceCents: 32000, unit: "por cento", city: "Campinas, SP", neighborhood: LOC.cambui.neighborhood, latitude: LOC.cambui.lat / 1e6, longitude: LOC.cambui.lng / 1e6, imageKey: null, gallery: "", cancellationPolicy: POLICY_DEFAULT, description: "Cento de doces finos artesanais em forminhas decoradas. Encomenda com pelo menos 7 dias de antecedência.", occasions: "casamento,aniversario,debutante,formatura,cha-bebe", featured: NO, createdAt: new Date(NOW) },
  { id: 12, companyId: 10, title: "Open bar completo com bartenders", category: "bebidas", kind: "servico", priceCents: 8900, unit: "por pessoa", city: "Campinas, SP", neighborhood: LOC.taquaral.neighborhood, latitude: LOC.taquaral.lat / 1e6, longitude: LOC.taquaral.lng / 1e6, imageKey: null, gallery: "", cancellationPolicy: POLICY_DEFAULT, description: "Bar de drinks clássicos e autorais, cerveja, refrigerante e água, com 2 bartenders por 5 horas. Mínimo de 50 convidados.", occasions: "casamento,debutante,formatura,corporativo,confraternizacao", featured: NO, createdAt: new Date(NOW) },
  { id: 13, companyId: 11, title: "Foto e filmagem de casamento — pacote completo", category: "fotografia", kind: "servico", priceCents: 390000, unit: "por evento", city: "São Paulo, SP", neighborhood: LOC.pinheiros.neighborhood, latitude: LOC.pinheiros.lat / 1e6, longitude: LOC.pinheiros.lng / 1e6, imageKey: null, gallery: "", cancellationPolicy: POLICY_DEFAULT, description: "Dois fotógrafos e um cinegrafista, making of, cerimônia e festa, álbum impresso e galeria online em até 30 dias.", occasions: "casamento", featured: YES, createdAt: new Date(NOW) },
  { id: 14, companyId: 11, title: "Cobertura fotográfica de aniversário infantil", category: "fotografia", kind: "servico", priceCents: 89000, unit: "por festa", city: "São Paulo, SP", neighborhood: LOC.pinheiros.neighborhood, latitude: LOC.pinheiros.lat / 1e6, longitude: LOC.pinheiros.lng / 1e6, imageKey: null, gallery: "", cancellationPolicy: POLICY_DEFAULT, description: "Fotógrafo por 4 horas, fotos tratadas em galeria online e mini álbum digital para compartilhar com a família.", occasions: "infantil,aniversario", featured: NO, createdAt: new Date(NOW) },
  { id: 15, companyId: 12, title: "Banda ao vivo para festas e casamentos", category: "musica", kind: "servico", priceCents: 450000, unit: "por evento", city: "Campinas, SP", neighborhood: LOC.baraoGeraldo.neighborhood, latitude: LOC.baraoGeraldo.lat / 1e6, longitude: LOC.baraoGeraldo.lng / 1e6, imageKey: null, gallery: "", cancellationPolicy: POLICY_DEFAULT, description: "Banda com 6 músicos, repertório de pop, sertanejo e clássicos de festa, som e iluminação de palco inclusos. Show de 3 horas.", occasions: "casamento,formatura,corporativo,confraternizacao", featured: NO, createdAt: new Date(NOW) },
  { id: 16, companyId: 13, title: "Maquiagem e penteado para noivas e debutantes", category: "beleza", kind: "servico", priceCents: 69000, unit: "por pessoa", city: "Campinas, SP", neighborhood: LOC.cambui.neighborhood, latitude: LOC.cambui.lat / 1e6, longitude: LOC.cambui.lng / 1e6, imageKey: null, gallery: "", cancellationPolicy: POLICY_DEFAULT, description: "Produção completa com teste prévio, maquiagem à prova d'água e penteado. Atendimento no local do evento.", occasions: "casamento,debutante,formatura", featured: NO, createdAt: new Date(NOW) },
  { id: 17, companyId: 14, title: "Assessoria e cerimonial completo do evento", category: "cerimonial", kind: "servico", priceCents: 290000, unit: "por evento", city: "Campinas, SP", neighborhood: LOC.centroCampinas.neighborhood, latitude: LOC.centroCampinas.lat / 1e6, longitude: LOC.centroCampinas.lng / 1e6, imageKey: null, gallery: "", cancellationPolicy: POLICY_DEFAULT, description: "Planejamento do início ao fim: orçamento, contratação de fornecedores, roteiro do dia e coordenação completa no evento.", occasions: "casamento,debutante,formatura,corporativo", featured: NO, createdAt: new Date(NOW) },
  { id: 18, companyId: 15, title: "Buquê de noiva e arranjos florais da festa", category: "flores", kind: "servico", priceCents: 120000, unit: "por festa", city: "Valinhos, SP", neighborhood: LOC.capuava.neighborhood, latitude: LOC.capuava.lat / 1e6, longitude: LOC.capuava.lng / 1e6, imageKey: null, gallery: "", cancellationPolicy: POLICY_DEFAULT, description: "Buquê personalizado, lapelas, arranjos de mesa e arco floral com flores da estação, montados no dia do evento.", occasions: "casamento,debutante,aniversario,religioso", featured: NO, createdAt: new Date(NOW) },
  { id: 19, companyId: 16, title: "Carro de noiva com motorista", category: "transporte", kind: "aluguel", priceCents: 95000, unit: "por evento", city: "São Paulo, SP", neighborhood: LOC.moema.neighborhood, latitude: LOC.moema.lat / 1e6, longitude: LOC.moema.lng / 1e6, imageKey: null, gallery: "", cancellationPolicy: POLICY_DEFAULT, description: "Carro executivo decorado com motorista por 4 horas: trajeto da cerimônia à festa e sessão de fotos inclusos.", occasions: "casamento,debutante", featured: NO, createdAt: new Date(NOW) },
  { id: 20, companyId: 16, title: "Van executiva para convidados — 15 lugares", category: "transporte", kind: "aluguel", priceCents: 78000, unit: "por dia", city: "São Paulo, SP", neighborhood: LOC.moema.neighborhood, latitude: LOC.moema.lat / 1e6, longitude: LOC.moema.lng / 1e6, imageKey: null, gallery: "", cancellationPolicy: POLICY_DEFAULT, description: "Van com ar-condicionado e motorista para levar e buscar convidados. Até 200 km inclusos no pacote.", occasions: "casamento,formatura,corporativo", featured: NO, createdAt: new Date(NOW) },
  { id: 21, companyId: 17, title: "Equipe de segurança e limpeza pós-festa", category: "apoio", kind: "servico", priceCents: 145000, unit: "por evento", city: "Campinas, SP", neighborhood: LOC.guanabara.neighborhood, latitude: LOC.guanabara.lat / 1e6, longitude: LOC.guanabara.lng / 1e6, imageKey: null, gallery: "", cancellationPolicy: POLICY_DEFAULT, description: "2 seguranças durante o evento, recepcionista de convidados e equipe de limpeza completa ao final da festa.", occasions: "casamento,aniversario,infantil,debutante,formatura,corporativo,confraternizacao,religioso", featured: NO, createdAt: new Date(NOW) },
];

// ---------------------------------------------------------------------------
// Reviews — 19 (prototype enrichment phase)
// Tuple: [listingId, authorName, rating, comment, daysAgo].
// createdAt is relative to the seed run, exactly as in the prototype
// (new Date(Date.now() - daysAgo * 24h)); it is NOT a fixed historical date.
// ---------------------------------------------------------------------------

const DEMO_REVIEW_TUPLES: Array<[number, string, number, string, number]> = [
  [1, "Mariana C.", 5, "Salão lindo, equipe super organizada. Nosso casamento foi perfeito do início ao fim.", 21],
  [1, "Roberto A.", 5, "Estrutura impecável e a cortina de luzes fez toda a diferença nas fotos.", 47],
  [1, "Fernanda L.", 4, "Espaço amplo e climatizado. Só achei o estacionamento apertado no fim da festa.", 63],
  [2, "Juliana P.", 5, "Lugar maravilhoso para o aniversário da minha mãe. Piscina limpa e deck enorme.", 12],
  [2, "Carlos E.", 5, "Fizemos nossa confraternização da empresa lá. Atendimento nota dez.", 35],
  [3, "Patrícia M.", 5, "As crianças não saíram da piscina. Estrutura ótima para festa infantil.", 18],
  [4, "André S.", 5, "Comida excelente e equipe de garçons muito atenciosa. Recomendo de olhos fechados.", 9],
  [4, "Camila R.", 5, "O cardápio agradou todos os convidados, do início ao fim da festa.", 28],
  [4, "Diego F.", 4, "Buffet muito bom. A reposição demorou um pouco no pico da festa, mas tudo delicioso.", 52],
  [5, "Lucas T.", 5, "O DJ animou a pista a noite toda e o som é de altíssima qualidade.", 15],
  [5, "Beatriz N.", 4, "Iluminação linda e pontualidade na montagem. Valeu muito a pena.", 40],
  [6, "Vanessa O.", 5, "Monitor super cuidadoso com as crianças. Festa tranquila para os pais.", 7],
  [7, "Marcos V.", 4, "Mesas e cadeiras limpas e entregues no horário combinado.", 22],
  [8, "Aline D.", 5, "A decoração ficou exatamente como sonhamos. Tema perfeito e muito capricho.", 11],
  [8, "Renata G.", 5, "Ficou tudo lindo nas fotos. As crianças amaram o painel.", 33],
  [13, "Thiago B.", 5, "As fotos ficaram emocionantes. Equipe discreta e muito profissional.", 26],
  [13, "Larissa H.", 5, "Álbum maravilhoso e a galeria online chegou antes do prazo.", 58],
  [12, "Rafael Q.", 5, "Drinks incríveis e bartenders animadíssimos. Sucesso na formatura.", 19],
  [10, "Sofia W.", 5, "Além de lindo, o bolo estava delicioso. A degustação ajudou muito na escolha.", 30],
];

const DEMO_REVIEWS: Array<typeof reviews.$inferInsert> =
  DEMO_REVIEW_TUPLES.map(([listingId, authorName, rating, comment, daysAgo], i) => ({
    id: i + 1,
    listingId,
    authorName,
    rating,
    comment,
    createdAt: new Date(NOW - daysAgo * DAY_MS),
  }));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function demoIds<T extends { id?: number }>(rows: readonly T[]): number[] {
  return rows.map((r) => {
    if (r.id == null) throw new Error("seed: demo row without an explicit id");
    return r.id;
  });
}

const DEMO_COMPANY_IDS = demoIds(DEMO_COMPANIES);
const DEMO_LISTING_IDS = demoIds(DEMO_LISTINGS);
const DEMO_REVIEW_IDS = demoIds(DEMO_REVIEWS);

type Counts = { companies: number; listings: number; reviews: number };

/**
 * Coexistence guard: abort if any demo id already exists with a DIFFERENT
 * identity. The live project already has listings/profiles from an earlier
 * attempt; without this check the seed could attach demo reviews to a
 * pre-existing listing (or skip a demo company) and silently corrupt the
 * catalog. Matching id + same identity is fine (idempotent re-run).
 */
async function assertNoIdConflicts(db: Db): Promise<void> {
  const existingCompanies = await db
    .select({ id: companies.id, name: companies.name })
    .from(companies)
    .where(inArray(companies.id, DEMO_COMPANY_IDS));
  for (const row of existingCompanies) {
    const demo = DEMO_COMPANIES.find((c) => c.id === row.id);
    if (demo && demo.name !== row.name) {
      throw new Error(
        `seed abortado: companies.id=${row.id} já existe com outro nome ("${row.name}", esperado "${demo.name}"). ` +
          `O banco já tem dados nesse id — não vou sobrescrever. Rode o seed num schema vazio ou peça ao coordenador para reconciliar os ids.`,
      );
    }
  }
  const existingListings = await db
    .select({ id: listings.id, title: listings.title })
    .from(listings)
    .where(inArray(listings.id, DEMO_LISTING_IDS));
  for (const row of existingListings) {
    const demo = DEMO_LISTINGS.find((l) => l.id === row.id);
    if (demo && demo.title !== row.title) {
      throw new Error(
        `seed abortado: listings.id=${row.id} já existe com outro título ("${row.title}", esperado "${demo.title}"). ` +
          `O banco já tem dados nesse id — não vou sobrescrever. Rode o seed num schema vazio ou peça ao coordenador para reconciliar os ids.`,
      );
    }
  }
  const existingReviews = await db
    .select({ id: reviews.id, listingId: reviews.listingId, authorName: reviews.authorName })
    .from(reviews)
    .where(inArray(reviews.id, DEMO_REVIEW_IDS));
  for (const row of existingReviews) {
    const demo = DEMO_REVIEWS.find((r) => r.id === row.id);
    if (
      demo &&
      (demo.listingId !== row.listingId || demo.authorName !== row.authorName)
    ) {
      throw new Error(
        `seed abortado: reviews.id=${row.id} já existe com outro conteúdo (autor "${row.authorName}", esperado "${demo.authorName}"). ` +
          `O banco já tem dados nesse id — não vou sobrescrever. Rode o seed num schema vazio ou peça ao coordenador para reconciliar os ids.`,
      );
    }
  }
}

/** Insert the demo rows. ON CONFLICT (id) DO NOTHING → re-running is a no-op. */
async function insertDemoData(db: Db): Promise<Counts> {
  const insertedCompanies = await db
    .insert(companies)
    .values(DEMO_COMPANIES)
    .onConflictDoNothing({ target: companies.id })
    .returning({ id: companies.id });
  const insertedListings = await db
    .insert(listings)
    .values(DEMO_LISTINGS)
    .onConflictDoNothing({ target: listings.id })
    .returning({ id: listings.id });
  const insertedReviews = await db
    .insert(reviews)
    .values(DEMO_REVIEWS)
    .onConflictDoNothing({ target: reviews.id })
    .returning({ id: reviews.id });
  return {
    companies: insertedCompanies.length,
    listings: insertedListings.length,
    reviews: insertedReviews.length,
  };
}

/** Point each table's id sequence past MAX(id), so later real inserts continue after the demo rows. */
async function resetSequences(db: Db): Promise<void> {
  for (const table of ["companies", "listings", "reviews"] as const) {
    // Table names are hardcoded literals, never user input.
    await db.execute(
      sql.raw(
        `SELECT setval(pg_get_serial_sequence('${table}', 'id'), COALESCE((SELECT MAX(id) FROM "${table}"), 0), true)`,
      ),
    );
  }
}

/**
 * Delete ONLY rows this seed created: matched by the seed's own id AND demo
 * identity (name/title/author+comment). Pre-existing rows — including the 3
 * listings and 1 profile from the earlier attempt — can never match and are
 * never touched. Deletes run in FK-safe order (reviews → listings →
 * companies). Returns how many demo rows were actually removed.
 */
async function removeDemoRows(db: Db): Promise<Counts> {
  let removedReviews = 0;
  for (let i = 0; i < DEMO_REVIEWS.length; i++) {
    const r = DEMO_REVIEWS[i]!;
    const id = DEMO_REVIEW_IDS[i]!;
    const deleted = await db
      .delete(reviews)
      .where(
        and(
          eq(reviews.id, id),
          eq(reviews.listingId, r.listingId),
          eq(reviews.authorName, r.authorName),
          eq(reviews.comment, r.comment),
        ),
      )
      .returning({ id: reviews.id });
    removedReviews += deleted.length;
  }
  let removedListings = 0;
  for (let i = 0; i < DEMO_LISTINGS.length; i++) {
    const l = DEMO_LISTINGS[i]!;
    const id = DEMO_LISTING_IDS[i]!;
    const deleted = await db
      .delete(listings)
      .where(and(eq(listings.id, id), eq(listings.title, l.title)))
      .returning({ id: listings.id });
    removedListings += deleted.length;
  }
  let removedCompanies = 0;
  for (let i = 0; i < DEMO_COMPANIES.length; i++) {
    const c = DEMO_COMPANIES[i]!;
    const id = DEMO_COMPANY_IDS[i]!;
    const deleted = await db
      .delete(companies)
      .where(and(eq(companies.id, id), eq(companies.name, c.name)))
      .returning({ id: companies.id });
    removedCompanies += deleted.length;
  }
  return {
    companies: removedCompanies,
    listings: removedListings,
    reviews: removedReviews,
  };
}

async function runSeed(
  db: Db,
  opts: { reset?: boolean },
): Promise<{ inserted: Counts; seeded: boolean }> {
  if (opts.reset) {
    const removed = await removeDemoRows(db);
    console.log(
      `Demo rows removed by --reset: ${removed.companies} companies, ${removed.listings} listings, ${removed.reviews} reviews.`,
    );
  }
  await assertNoIdConflicts(db);
  const inserted = await insertDemoData(db);
  await resetSequences(db);
  const seeded =
    inserted.companies + inserted.listings + inserted.reviews > 0;
  return { inserted, seeded };
}

/**
 * Shared seed core, also used by the `seedCatalog` server action in
 * src/actions.ts (kept for compatibility — see the header note about the
 * recommended removal of that action from the production API).
 */
export async function seedCatalog(opts: { reset?: boolean } = {}): Promise<{
  seeded: boolean;
}> {
  console.warn(DEMO_WARNING);
  const db = getDb();
  const { seeded } = await runSeed(db, opts);
  return { seeded };
}

// ---------------------------------------------------------------------------
// Standalone CLI: `bun run src/seed.ts --demo [--reset | --remove]`
// Nothing in this block runs on import (import.meta.main is false when the
// module is imported by the server), so importing this file never seeds.
// ---------------------------------------------------------------------------

const USAGE = `Usage (from server/):
  bun run src/seed.ts --demo            Insert the demo catalog (idempotent)
  bun run src/seed.ts --demo --reset    Delete demo rows, then re-insert them
  bun run src/seed.ts --demo --remove   Delete demo rows only, no insert

Production starts with ZERO demo data: simply do not run this script.
Real companies register in the app and build their own portfolio there.
The 3 pre-existing listings and 1 supplier profile in the live project are
never touched by this script (see SEED_DECISION.md).`;

async function main(): Promise<number> {
  console.warn(DEMO_WARNING);
  const args = process.argv.slice(2);
  const flags = new Set(args);
  const unknown = args.filter(
    (a) => a !== "--demo" && a !== "--reset" && a !== "--remove",
  );
  if (unknown.length > 0) {
    console.error(`Unknown flag(s): ${unknown.join(", ")}\n\n${USAGE}`);
    return 1;
  }
  if (flags.has("--reset") && flags.has("--remove")) {
    console.error("--reset and --remove are mutually exclusive.\n\n" + USAGE);
    return 1;
  }
  if (!flags.has("--demo")) {
    console.error(
      "Refusing to run without --demo: this script inserts DEMO data.\n\n" +
        "To start production with zero demo data, do nothing — do not run this script.\n" +
        "Real companies register in the app and build their own portfolio there.\n\n" +
        USAGE,
    );
    return 1;
  }
  try {
    const db = getDb(); // throws a clear error when DATABASE_URL is missing
    if (flags.has("--remove")) {
      const removed = await removeDemoRows(db);
      console.log(
        `Demo rows removed: ${removed.companies} companies, ${removed.listings} listings, ${removed.reviews} reviews. ` +
          `Pre-existing rows were not touched.`,
      );
      return 0;
    }
    const { inserted, seeded } = await runSeed(db, {
      reset: flags.has("--reset"),
    });
    console.log(
      seeded
        ? `Demo catalog seeded: ${inserted.companies} companies, ${inserted.listings} listings, ${inserted.reviews} reviews inserted ` +
            `(17 companies / 21 listings / 19 reviews in the demo set; the rest already existed).`
        : "Demo catalog already present: 0 new rows inserted (17 companies / 21 listings / 19 reviews already in place).",
    );
    console.log(
      "Pre-existing rows (e.g. the 3 listings and 1 profile from the earlier attempt) were not touched.",
    );
    return 0;
  } catch (err) {
    console.error(
      "seed failed:",
      err instanceof Error ? err.message : String(err),
    );
    return 1;
  } finally {
    await closeDb();
  }
}

if (import.meta.main) {
  process.exitCode = await main();
}

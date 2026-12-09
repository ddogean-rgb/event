# event — marketplace de eventos (código de produção)

Rebuild standalone do protótipo `event` (Hatch Space v7) como aplicação real:
marketplace onde empresas se cadastram e anunciam serviços de eventos
(casas de festas, chácaras, equipamentos, brinquedos, buffet, compra e venda
de equipamentos), com agendamento, chat, carrinho e pagamento integrado.

**Custo de largada: R$ 0.** Um único Render Free Web Service + Supabase
Postgres Free + Supabase Auth (e-mail). Nenhum serviço pago.

> Origem: o protótipo não podia ser exportado (artefato full-stack), então
> foi recriado arquivo a arquivo a partir do fonte extraído em
> `.extracted/` (extração verificada: 36/36 arquivos com hash idêntico ao
> snapshot v7 do artefato). O protótipo continua intacto; este diretório é
> o código novo.

## Arquitetura

```
┌─────────────────────────────┐      POST /api/actions {action, args}
│ client/  Vite + React 19    │ ───────────────────────────────────▶
│ (SPA; servida pelo servidor │      Authorization: Bearer <JWT Supabase>
│  em produção)               │ ◀───────────────────────────────────
└─────────────────────────────┘      JSON do resultado, ou {error}
┌─────────────────────────────┐
│ server/  Bun + Hono         │ ──▶ Postgres (Supabase) via DATABASE_URL
│ + Drizzle ORM (pg)          │ ──▶ Supabase Auth (JWT + link de confirmação por e-mail)
└─────────────────────────────┘
```

- **API única:** `POST /api/actions` com `{action, args}` (30 ações; a
  `seedCatalog` do protótipo foi **removida** da API — ver "Seed" abaixo).
  `GET /api/health` responde `{ok, dbConfigured, authConfigured}` mesmo
  sem banco.
- **Em produção** o servidor serve o cliente compilado (`client/dist`)
  com fallback SPA; `/api/*` nunca é servido como estático.
- **Deploy:** um Render Free Web Service (`render.yaml` + `scripts/`);
  Bun já vem pré-instalado no runtime Node do Render.

## Projeto Supabase alvo (existente — não criar outro)

| Item | Valor |
|---|---|
| Projeto | "ddogean@gmail.com's Project" (`cgahusgbqeyfowghvvnn`) |
| Organização / plano | `event-app` / Free Plan |
| Região | us-west-2 (Oregon) |
| Status | Resumido e online (estava pausado; retomado sem custo em 2026-12-08) |

### Tabelas existentes: reutilizadas × adicionadas

O projeto já continha 7 tabelas de uma tentativa anterior (antes do
protótipo event). **Nada foi apagado.** A migração (`drizzle/0001_init.sql`)
é só aditiva (`CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS`).

**Reutilizadas** (nunca `DROP`/`DELETE`; a migração só adiciona colunas):

| Tabela | Uso no event |
|---|---|
| `profiles` | Tabela de usuários do app; `profiles.id` (TEXT) = id do usuário no Supabase Auth. Colunas pré-existentes (`cnpj`, `stripe_account_id`, `stripe_onboarded`) não são declaradas nem escritas pelo backend. |
| `listings` | Anúncios. |
| `bookings` | Reservas (`+ user_id` adicionado). |
| `messages` | Mensagens do chat. |
| `reviews` | Avaliações. |

`notifications` e `support_requests` existem no projeto, mas **não são
usadas** por este backend e foram deixadas intactas.

**Adicionadas:** `companies`, `subscriptions`, `orders`, `order_items`,
`cart_items`, `favorites`, `blocked_dates`, `conversations`, `sessions`
(compatibilidade com o protótipo; sem uso), `email_otp_attempts`.

**Dados pré-existentes deixados intactos, aguardando decisão do dono:**
3 anúncios em `listings` ("Terraço Skyline ao Pôr do Sol",
"Buffet Gastronômico Premium", "DJ + Som & Iluminação") e 1 perfil
fornecedor em `profiles` (criado 2026-09-29). O `getCatalog` ignora
anúncios sem empresa conhecida, então esses 3 não aparecem no catálogo
até serem vinculados a uma empresa. **Geanluca ainda precisa confirmar
se esses 3 anúncios e 1 perfil são dele e devem ser mantidos.**

> ⚠️ **Antes de rodar a migração no projeto real, execute o checklist de
> reconciliação em `server/src/SCHEMA_NOTES.md`.** As colunas exatas das
> tabelas existentes não foram inspecionadas neste trabalho (sem acesso
> ao banco aqui); o schema assume que elas usam os mesmos nomes/tipos do
> protótipo (ids inteiros, `price_cents` em centavos, `event_date` como
> texto `YYYY-MM-DD`, `status` `confirmado`/`cancelado`, timestamps em
> milissegundos bigint, `profiles.id` = uid do Auth). Se `listings.id`
> for UUID (e não inteiro) ou `profiles` usar outros nomes de coluna, o
> schema e as actions precisam ser adaptados primeiro. Faça backup antes.

Detalhe de RLS: o backend conecta via `DATABASE_URL` (Postgres direto,
que ignora RLS); o cliente usa a anon key (RLS se aplica). Ver
`server/src/SCHEMA_NOTES.md`.

## Variáveis de ambiente

Nunca commitar valores reais. Local: copiar `.env.example` → `.env`.
No Render: definir no Dashboard (serviço → Environment).

| Variável | Onde | Origem do valor |
|---|---|---|
| `DATABASE_URL` | servidor (runtime) | Supabase → Project Settings → Database → Connection string (recomendado: Session pooler) |
| `SUPABASE_URL` | servidor + build do cliente | Supabase → Project Settings → API → Project URL |
| `SUPABASE_ANON_KEY` | servidor + cliente | Supabase → Project Settings → API → anon public key |
| `SUPABASE_SERVICE_ROLE_KEY` | **só servidor** (nunca no cliente) | Supabase → Project Settings → API → service_role secret key |
| `VITE_API_URL` | cliente (build) | Padrão `/api` (mesma origem). Só mudar se a API morar noutra origem. |
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | cliente (build) | Se vazias, o build deriva de `SUPABASE_URL` / `SUPABASE_ANON_KEY` (ver `scripts/render-build.sh`). |
| `PORT` | servidor | Padrão 3000. No Render, o Render define. |
| `CLIENT_ORIGIN` | servidor (opcional) | Em produção, trava o CORS para a origem do cliente. Sem ele, CORS é permissivo (dev). |

## Rodar localmente

Pré-requisitos: Bun 1.4+ e Node 20+ (npm).

```bash
# 1. Dependências
cd server && bun install
cd ../client && npm install

# 2. Ambiente (servidor)
cp ../.env.example ../server/.env   # preencher com os valores reais
# ou exportar DATABASE_URL / SUPABASE_URL / SUPABASE_ANON_KEY /
# SUPABASE_SERVICE_ROLE_KEY no shell.

# 3. Migração (aplica drizzle/0001_init.sql — aditiva; rode o checklist
#    de server/src/SCHEMA_NOTES.md antes, na primeira vez contra o
#    projeto real)
cd server && bun run db:migrate

# 4. Dev (API em :3000 + Vite com proxy /api → localhost:3000)
bun run dev            # na raiz: scripts/dev.sh (API + Vite juntos)
# ou separado:
cd server && bun run dev
cd client && npm run dev

# 5. Build de produção + servidor servindo o cliente
cd client && npm run build
cd ../server && bun run start   # http://localhost:3000
```

Scripts úteis: `server`: `dev`, `start`, `typecheck`, `db:generate`,
`db:migrate`, `db:migrate:local`, `seed:demo`. `client`: `dev`, `build`,
`preview`, `typecheck`. Raiz: `install:all`, `build`, `start`, `dev`.

## Seed (dados de demonstração) — decisão

**Recomendado para o lançamento: começar com ZERO dados de demonstração.**
Empresas reais se cadastram e montam o portfólio dentro do app.

- O seed **nunca** roda sozinho: `server/src/seed.ts` só roda por CLI,
  com flag explícita: `cd server && bun run src/seed.ts --demo`
  (ou `bun run seed:demo`). Sem `--demo`, ele recusa e explica.
- Contém o catálogo do protótipo: 17 empresas, 21 anúncios, 19 avaliações
  (Campinas/Valinhos/SP — **não** Curitiba, a região de lançamento).
- Coexiste com os dados pré-existentes: nunca apaga nem sobrescreve os
  3 anúncios e 1 perfil antigos; `--reset`/`--remove` só tocam linhas
  criadas pelo próprio seed (por id + nome/título).
- `bun run src/seed.ts --demo --remove` apaga só as linhas demo.
- A ação `seedCatalog` foi **removida da API HTTP**: o seed só existe
  via CLI, por um operador. Detalhes e ambiguidades em
  `server/src/SEED_DECISION.md`.

## Regras de negócio (preservadas do protótipo)

- **Pagamento: Pix e cartão de crédito apenas. Sem boleto.**
- **Taxa de serviço de 10% sobre o total pago pelo cliente:**
  `total = arredonda(subtotal / 0,9)`; `taxa = total − subtotal`.
  Só incide sobre itens de empresas **sem** plano ativo.
- **Planos da empresa:** Semestral **R$ 1.997** (6 meses) / Anual
  **R$ 2.997** (12 meses). Com plano ativo, **não há taxa de 10%** nas
  vendas da empresa. Renovação estende a partir do vencimento anterior.
- 14 categorias; filtro "Qual é o seu evento?" (casamento, aniversário,
  infantil, 15 anos, formatura, corporativo, chá de bebê,
  confraternização, batizado/religioso); avaliações por anúncio e por
  empresa; calendário de disponibilidade de 2 meses com datas reservadas
  bloqueadas; busca por cidade e bairro + modo Mapa; selo de empresa
  verificada; favoritos; perfil público da empresa; regras de
  cancelamento; galeria de fotos com miniaturas.
- Identidade visual: azul-claro e branco, estilo Airbnb, acento
  `#0ea5e9`, fonte Nunito Sans.

## Autenticação e verificação de e-mail (Supabase Auth)

- Cadastro/login por Supabase Auth (JWT com expiração; sessões do
  protótipo, que nunca expiravam, foram eliminadas).
- Verificação por **link de confirmação enviado por e-mail real** (o
  template padrão do Supabase — não existe código de 6 dígitos; o
  template não envia código sem SMTP próprio, e SMTP próprio não será
  configurado): cadastro chama `supabase.auth.signUp` (o Supabase envia
  o e-mail com o link); ao tocar no link, o usuário volta ao app e a
  sessão é lida da URL (hash implícito, código PKCE ou token_hash —
  ver `client/src/lib/auth.tsx`); reenvio do link com cooldown de 60 s
  (tabela `email_otp_attempts`, 429 quando excede). **Nenhum código é
  exibido na tela** — o código de demonstração do protótipo
  (`demoVerificationCode`) foi eliminado do cliente e do servidor.
- **Já configurado no projeto** (verificado em 2026-12-08): provedor de
  e-mail habilitado, "Allow new users to sign up" ON, "Confirm email" ON.
  Sem SMTP próprio — usa o remetente e os templates padrão do Supabase,
  aceitável para o lançamento. **Não configurar SMTP próprio.**
- Itens para o dono **conferir no dashboard** (não são mudanças de
  código): Authentication > URL Configuration — Site URL
  `https://event-hpqn.onrender.com` e Redirect URLs
  `https://event-hpqn.onrender.com/**` (a Site URL antiga era
  http://localhost:3000 e quebrava o link no celular); o template
  "Confirm signup" é o padrão do Supabase e envia só o link
  (`{{ .ConfirmationURL }}`), sem código.

## Correções de segurança vs. o protótipo (obrigatórias pré-lançamento)

1. **Verificação de e-mail aplicada no servidor:** checkout, assinatura
   de plano, cadastro de empresa e criação de anúncio rejeitam com 403
   quando o e-mail não está verificado. No protótipo, o bloqueio era
   só na interface.
2. **Dados por usuário:** carrinho, favoritos, pedidos, reservas e chat
   são filtrados pelo usuário autenticado (JWT). No protótipo, tudo era
   global/compartilhado.
3. **Sessões com expiração** (JWT do Supabase Auth).
4. **Checkout atômico:** rechecagem de disponibilidade + criação de
   pedido/itens/reserva + limpeza do carrinho numa só transação, com
   índice único parcial que impede dupla reserva da mesma data.
5. **Correções de bugs:** renovação de plano passa a contar do
   vencimento anterior (não de "agora"); junção de itens no carrinho
   considera a data do evento.
6. **Seed fora da API:** `seedCatalog` não existe mais como ação HTTP.

## Deploy (o que falta — nada foi implantado neste trabalho)

Ver o passo a passo em `DEPLOY_NOTES.md`. Resumo:

1. Confirmar no dashboard do Supabase: Site URL
   `https://event-hpqn.onrender.com` e Redirect URLs
   `https://event-hpqn.onrender.com/**` (itens acima); rodar o checklist
   de `server/src/SCHEMA_NOTES.md` e fazer backup.
2. Rodar a migração contra o projeto (`bun run db:migrate` com
   `DATABASE_URL` do projeto).
3. No Render: criar o serviço a partir do Blueprint (`render.yaml`) e
   definir as 4 variáveis secretas no Dashboard (`DATABASE_URL`,
   `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`).
4. Verificar `/api/health`, cadastro/login/verificação e um fluxo de
   compra com valor baixo antes do piloto.
5. **Depois:** integração Asaas (pagamento real com split) — fora deste
   trabalho; e domínio próprio (opcional, futuro).

Limites gratuitos conhecidos: Render Free dorme após ~15 min sem
acesso (cold start de ~30–60 s); Supabase Free pausa após 1 semana sem
uso (basta retomar no dashboard, sem custo).

## O que foi verificado de fato (2026-12-08, por quem reconstruiu)

Executado e aprovado aqui:

- Extração do protótipo: 36/36 arquivos com hash idêntico ao snapshot v7.
- `bun install` no servidor (48 pacotes) e `npm install` no cliente
  (96 pacotes).
- `tsc --noEmit` no servidor e no cliente: sem erros.
- `npm run build` no cliente: `dist/` gerado (JS 584 kB, CSS, 15
  imagens). Aviso informativo do Vite: chunk > 500 kB (sem code-splitting).
- Boot do servidor sem variáveis de ambiente: `GET /api/health` →
  `200 {"ok":true,"dbConfigured":false,"authConfigured":false}`;
  `getPlans` → 200 com os planos corretos; `seedCatalog` → 400
  "Ação desconhecida"; ação desconhecida → 400; `GET /` serve o
  `index.html` do cliente, asset → 200, rota SPA → fallback para
  `index.html`.
- Busca por `seedCatalog` no cliente: zero ocorrências; busca por
  `demoVerificationCode` em cliente+servidor: zero ocorrências.

**Não verificado aqui (falta fazer, com acesso ao banco):**

- Nada que dependa de Postgres foi testado: não há Postgres local
  nesta máquina (sem `psql`, sem Docker). Migração, seed e todas as
  ações com banco nunca rodaram contra um banco real.
- O fluxo de confirmação por link de ponta a ponta (cadastro → e-mail →
  link → conta verificada) não foi testado ao vivo.
- Teste de integração cliente ↔ API ao vivo também não foi feito
  (o cliente foi verificado só em build/tipo).

## Quirks conhecidos

- Sem `DATABASE_URL`, ações que precisam do banco devolvem o erro claro
  de configuração antes mesmo da checagem de autenticação (com o banco
  configurado, a checagem de auth acontece normalmente: 401 sem login).
- O cliente usa `VITE_API_URL` com padrão `/api`; o proxy de dev no
  `vite.config.ts` aponta `/api` para `http://localhost:3000`.
- O bundle JS único tem 584 kB (aviso do Vite); code-splitting é
  melhoria futura, não bloqueia o lançamento.

## Mapa de arquivos

```
event-real/
├── README.md                  ← este arquivo
├── DEPLOY_NOTES.md            ← passo a passo do primeiro deploy
├── render.yaml                ← Blueprint Render (1 web service, free)
├── package.json               ← scripts raiz (install:all, build, start, dev)
├── .env.example               ← placeholders das variáveis (sem segredos)
├── scripts/                   ← render-build.sh, render-start.sh, dev.sh
├── .extracted/                ← fonte do protótipo (somente leitura)
├── client/                    ← Vite + React 19 (App.tsx, api.ts, lib/auth.tsx, lib/supabase.ts)
├── server/                    ← Bun + Hono + Drizzle (index.ts, actions.ts, schema.ts, db.ts, seed.ts, migrate.ts, SCHEMA_NOTES.md, SEED_DECISION.md)
└── drizzle/                   ← 0001_init.sql (migração aditiva) + meta/_journal.json
```

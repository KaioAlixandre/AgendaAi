# Filux: plano de implementação

SaaS de fila virtual para barbearias. O cliente entra na fila pelo link ou QR Code da barbearia, acompanha a posição em tempo real e recebe avisos no WhatsApp. O dono e os barbeiros operam a fila e o caixa num painel. O super admin (você) gerencia as barbearias.

## Andamento

| Fase | Situação |
|---|---|
| 0. Fundação | ✅ concluída |
| 1. Fila (cliente + painel + TV) | ✅ concluída |
| 2. WhatsApp (send-api) | ✅ concluída: envio por instância de cada barbearia, token criptografado, retry com espera crescente, acompanhamento do status na send-api, mensagens editáveis, histórico/falhas no painel, recuperação de senha por código |
| 3. Caixa | ⏳ próxima |

## Decisões tomadas

| Tema | Decisão |
|---|---|
| Modelo | SaaS multi-barbearia. Cobrança das barbearias fica para depois (cadastro manual no super admin) |
| Fila | Fila única por barbearia; o barbeiro que estiver livre chama o próximo |
| Serviços | Cliente escolhe vários serviços (tempos e valores somam) |
| Agendamento | Fora do MVP, fase futura |
| Conta do cliente | Conta única no SaaS (WhatsApp + senha), histórico separado por barbearia |
| Recuperar senha | Código enviado no WhatsApp |
| Tela pública | Fila (pessoas na frente + tempo estimado) visível sem login; login só para entrar |
| Ações do cliente na fila | Sair da fila, trocar serviços |
| Limite da fila | Só pausa manual |
| WhatsApp | send-api, uma API própria sua. **Cada barbearia conecta o próprio número/instância** |
| Aviso "volte" | Dispara no que vier primeiro: faltam N clientes **ou** X minutos (padrão 2 / 20 min, configurável) |
| Mensagens | Entrou na fila, aviso de proximidade, é a sua vez, foi pulado, recibo/agradecimento |
| Perfis | Super admin, Dono (pode atender como barbeiro), Barbeiro (sem financeiro/configurações) |
| Pular | Cliente sai da fila (`no_show`) |
| Fluxo | Chamar → Iniciar → Finalizar (mede o tempo real do atendimento) |
| Telas | Cliente (PWA), painel celular + PC/tablet (responsivo), modo TV, super admin |
| Pagamento | Pode dividir em várias formas: Dinheiro, Débito, Crédito, Pix (manual) |
| Caixa | Desconto, venda de produtos com estoque simples, abertura/fechamento de caixa |
| Relatórios | Dia/semana/mês por forma de pagamento, débito x crédito, ranking de serviços e horários de pico, exportar Excel/PDF |
| Pix automático | Fora do MVP |
| Stack | Node.js + TypeScript + Fastify + Prisma + MySQL 8 + Socket.IO; React + Vite (PWA) |
| Acesso do cliente | Link por barbearia (`/b/:slug`) + QR Code para imprimir |
| Visual | Tema padrão Filux; cada barbearia define logo e cor principal |
| Deploy | VPS com Docker Compose |
| Repositório | Repo próprio em `AgendaAi` + repositório no GitHub |

---

## 1. Arquitetura

```
agendaai/
├─ apps/
│  ├─ api/        Fastify + Prisma + Socket.IO + worker de mensagens
│  └─ web/        React + Vite (PWA): rotas /b/:slug (cliente), /painel, /tv/:slug, /admin
├─ packages/
│  └─ shared/     tipos e validações (zod) usados pela api e pela web
├─ docker-compose.yml       produção (ver DEPLOY.md)
├─ docker-compose.dev.yml   MySQL para desenvolvimento
└─ .env.production.example
```

- **Multi-tenant:** todas as tabelas de negócio têm `shop_id`; o backend sempre filtra pela barbearia do usuário logado (barbeiros) ou pelo `slug` da URL (cliente).
- **Tempo real:** uma sala Socket.IO por barbearia (`shop:{id}`). Eventos: `queue:updated`, `entry:called`. Cliente, painel e TV escutam a mesma sala.
- **Mensagens:** interface `MessageProvider` com a implementação `SendApiProvider` (usa a URL e o token da instância de cada barbearia) e `ConsoleProvider` para desenvolvimento. Envio assíncrono por tabela `notifications` + worker com retry.

---

## 2. Modelo de dados (MySQL)

```
shops                id, name, slug(unique), logo_url, primary_color, timezone,
                     queue_open, notify_positions(2), notify_minutes(20),
                     sendapi_url, sendapi_token(criptografado), sendapi_instance, status(active|blocked), created_at
customers            id, name, phone(unique, global), password_hash, created_at
staff                id, shop_id, name, phone/email, password_hash, role(owner|barber),
                     attends(bool, dono que também atende), active
super_admins         id, email, password_hash
services             id, shop_id, name, price_cents, duration_min, active, sort
products             id, shop_id, name, price_cents, stock_qty, active
queue_entries        id, shop_id, customer_id(null em encaixe), guest_name, guest_phone,
                     status(waiting|called|in_service|done|no_show|cancelled),
                     source(app|manual), staff_id(quem atendeu),
                     joined_at, called_at, started_at, finished_at, notified_at, queue_date
queue_entry_items    id, queue_entry_id, type(service|product), ref_id, name_snapshot,
                     price_cents, duration_min, qty
cash_sessions        id, shop_id, opened_by, opened_at, opening_cents, closed_by, closed_at,
                     counted_cents, expected_cents, notes
payments             id, shop_id, queue_entry_id(null p/ venda avulsa), cash_session_id,
                     method(cash|debit|credit|pix_manual|pix_auto), amount_cents,
                     status(paid|refunded), external_id(null, p/ gateway futuro), paid_at
sales                id, shop_id, queue_entry_id(null), subtotal_cents, discount_cents, total_cents, created_by, created_at
notifications        id, shop_id, queue_entry_id, type(joined|almost|called|no_show|receipt|otp),
                     phone, body, status(pending|sent|failed), attempts, last_error, sent_at
message_templates    id, shop_id, type, body (com variáveis {nome}, {posicao}, {tempo}, {barbearia})
password_resets      id, customer_id, code_hash, expires_at, used_at
audit_log            id, shop_id, actor_type, actor_id, action, entity, entity_id, data(json), created_at
```

Dinheiro sempre em centavos (`INT`). Preço e duração são copiados para `queue_entry_items` (snapshot), para o histórico não mudar quando o preço mudar.

---

## 3. Regras de negócio

- **Entrar:** fila aberta e cliente sem outra entrada ativa **na mesma barbearia** no dia.
- **Trocar serviços:** permitido enquanto `waiting`; recalcula as estimativas de todos.
- **Sair:** `waiting → cancelled`.
- **Posição:** entradas `waiting` com `joined_at` anterior.
- **Tempo estimado:** (tempo restante dos atendimentos em curso + soma das durações de quem está na frente) ÷ barbeiros em atendimento ativo. Depois, usar a média real (`finished_at − started_at`) por serviço.
- **Aviso de proximidade:** após cada mudança, para cada entrada `waiting` sem `notified_at`, se posição ≤ `notify_positions` ou estimativa ≤ `notify_minutes`, enfileira a mensagem e marca `notified_at`.
- **Chamar próximo:** o barbeiro livre chama a primeira `waiting` → `called` + mensagem "é a sua vez".
- **Iniciar:** `called → in_service`. **Finalizar:** abre o modal do caixa (itens, produtos extras, desconto, pagamentos divididos; a soma precisa bater) → `done` + recibo.
- **Pular:** `called|waiting → no_show` + mensagem "foi pulado".
- **Encaixe manual:** nome obrigatório, telefone opcional (com telefone, recebe mensagens).
- **Pausa:** `queue_open = false` bloqueia novas entradas; quem já está continua.
- **Caixa:** é preciso abrir o caixa para registrar pagamentos; no fechamento, compara o contado com o esperado em dinheiro.
- **Virada do dia:** um job encerra as entradas abertas de dias anteriores.
- **Permissões:** barbeiro opera a fila e finaliza atendimentos, mas não vê relatórios nem configurações; o dono vê tudo; o super admin gerencia barbearias.

---

## 4. Fases de entrega

### Fase 0: fundação
- `git init` + repositório no GitHub, monorepo (npm workspaces), TypeScript, ESLint/Prettier.
- Docker Compose (MySQL 8), Prisma schema + migrations, `.env.example`.
- Seed: super admin, uma barbearia demo, dono, barbeiro, serviços e produtos.
- Auth: JWT com três tipos de sujeito (customer, staff, super_admin).

### Fase 1: fila (cliente + painel)
- Página pública `/b/:slug`: logo/cor da barbearia, fila aberta/fechada, pessoas na frente, tempo estimado.
- Cadastro/login do cliente; escolher serviços; entrar, trocar serviços e sair; "minha posição" em tempo real.
- Painel `/painel`: lista do dia, Chamar → Iniciar → Finalizar (pagamento simples provisório), Pular, Encaixe manual, Pausar/abrir fila.
- Modo TV `/tv/:slug`.
- Testes automatizados das regras da fila.

### Fase 2: WhatsApp (send-api)
- Tela da barbearia para conectar a instância (URL/token/instância e status da conexão).
- Worker de envio com retry, log de falhas visível no painel.
- As cinco mensagens + OTP de recuperação de senha; templates editáveis.

### Fase 3: caixa
- Abertura/fechamento de caixa, pagamento dividido, desconto, produtos com estoque, venda avulsa de produto.

### Fase 4: relatórios
- Resumo por período e forma de pagamento, débito x crédito, ranking de serviços, horários de pico, histórico por cliente, exportação Excel/PDF.

### Fase 5: gestão e super admin
- Configurações da barbearia (dados, logo, cor, serviços, produtos, equipe, parâmetros do aviso), QR Code para impressão.
- Super admin: criar, editar, bloquear barbearias.

### Fase 6: produção
- PWA instalável, Docker de produção (nginx + HTTPS), backup diário do MySQL, logs.

### Depois
- Pix automático, cobrança automática das barbearias, agendamento com horário, app nas lojas.

---

## 5. Riscos

- **WhatsApp não oficial:** risco de banimento do número e de instância desconectada → monitorar o status e avisar o dono no painel; a posição em tempo real no app funciona mesmo sem WhatsApp.
- **Estimativa de tempo:** começa pela duração cadastrada e se ajusta com a média real.
- **LGPD:** termo de uso e privacidade, aceite para receber mensagens, exclusão de conta.
- **Segredos:** o token da send-api de cada barbearia fica criptografado no banco.

---

## Pendências

- A send-api só informa se a instância está conectada com o JWT do usuário dela (não com o token da instância). Por isso o painel usa "Enviar teste" para validar a conexão. Se a send-api ganhar uma rota de status da instância via `Client-Token`, dá para mostrar "conectado/desconectado" direto no painel.

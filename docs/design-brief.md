# Filux: briefing de design (tela por tela)

**Como usar:** cole primeiro o **Prompt mestre** (seção 0) na IA de design. Depois peça uma tela por vez, colando o bloco da tela. Cada bloco já repete o essencial, então funciona sozinho se a IA "esquecer" o contexto.

**Como me devolver as imagens:** salve cada imagem com o código da tela no nome (ex.: `C1-home.png`, `P2-caixa-desktop.png`, `P2-caixa-mobile.png`). Se a IA gerar variações, mande só a escolhida. Telas do cliente: só mobile. Telas do painel: desktop e mobile.

---

## 0. Prompt mestre (colar primeiro)

```
Você vai desenhar as telas de um SaaS brasileiro chamado Filux: uma fila virtual para barbearias.
O cliente entra na fila pelo celular (por um link ou QR Code da barbearia), acompanha a posição
em tempo real e recebe um aviso no WhatsApp quando a vez dele está chegando. A equipe da
barbearia usa um painel para chamar os clientes, cobrar (caixa) e ver relatórios.

Idioma: português do Brasil. Moeda: R$ 1.234,56. Horas: 14:30. Datas: 18/12/2026.

ESTILO GERAL
- Moderno, limpo, confiável, com cara de app de verdade (não de site antigo). Referências de
  sensação: Nubank, iFood (painel do parceiro), Linear, Stripe Dashboard.
- Fundo claro e quente (#F5F5F4), cartões brancos com borda sutil (#E7E5E4), cantos
  arredondados (12–16px), sombras muito leves.
- Cor de destaque da barbearia: âmbar/cobre #B45309 (cada barbearia pode escolher a sua, então
  use a cor de destaque só em botões principais, item ativo, números importantes e ícones-chave).
- Texto principal #1C1917, secundário #78716C.
- Cores de status: verde #15803D (aberto, pago, finalizado), amarelo/âmbar #B45309 em fundo
  #FEF3C7 (chamado, atenção), azul #1D4ED8 em fundo #DBEAFE (em atendimento),
  vermelho #B91C1C em fundo #FEE2E2 (fechado, falhou, não compareceu), cinza (aguardando).
- Tipografia: sans-serif moderna (Inter ou similar). Números grandes e fortes para posição na
  fila, tempo e valores.
- Ícones de linha (estilo Lucide/Phosphor), sem emojis na interface.
- Botões: primário preenchido com a cor de destaque, secundário com borda, perigo em vermelho.
  Altura confortável para o dedo (mínimo 44px).
- Acessível: bom contraste, nada de texto cinza-claro sobre branco.

DOIS PÚBLICOS
1. Cliente da barbearia (só celular, 390×844): tela simples, poucas decisões, botões grandes.
   O topo mostra logo e nome da barbearia (não do Filux). Rodapé discreto "feito com Filux".
2. Equipe (dono e barbeiros), no painel: desktop 1440×900 com menu lateral à esquerda, e
   versão celular 390×844 com barra de abas embaixo. Informação densa, mas organizada.

DADOS DE EXEMPLO (use sempre os mesmos, para as telas conversarem entre si)
- Barbearia: "Barbearia do Zé", logo redondo com um bigode estilizado, link filux.com.br/b/barbearia-do-ze
- Equipe: Zé Carlos (dono, também atende), Rafael Souza (barbeiro), Lucas Lima (barbeiro)
- Serviços: Corte R$ 40,00 (30 min) · Barba R$ 30,00 (20 min) · Corte + Barba R$ 65,00 (50 min)
  · Sobrancelha R$ 15,00 (10 min) · Pigmentação R$ 50,00 (40 min)
- Produtos: Pomada modeladora R$ 35,00 (estoque 8) · Óleo para barba R$ 45,00 (estoque 3)
  · Refrigerante lata R$ 6,00 (estoque 24) · Água R$ 4,00 (estoque 30)
- Clientes: João Pedro Alves, Marcos Vinícius, Carlos Eduardo, Felipe Santos, Bruno Henrique,
  Thiago Ramos, Gabriel Costa
- Fila agora: 1 em atendimento (João Pedro, com Rafael, desde 14:10), 1 chamado (Marcos, por
  Zé Carlos), 4 aguardando (Carlos, Felipe, Bruno, Thiago), espera para quem entrar: ~45 min
- Hoje: 14 atendimentos, R$ 812,00 faturado (Pix R$ 420,00 · Dinheiro R$ 152,00 · Débito
  R$ 130,00 · Crédito R$ 110,00)

Entregue cada tela como uma imagem em alta resolução, sem moldura de celular/navegador
(ou com moldura mínima), com dados realistas preenchidos (nada de "Lorem ipsum").
```

---

## 1. Telas do cliente (celular, 390×844)

### C1: Home da barbearia (fila aberta)
**É a primeira tela que o cliente vê ao abrir o link ou ler o QR Code.**

```
Tela C1 – Home da barbearia (cliente, celular 390×844), fila ABERTA.
Objetivo: em 3 segundos o cliente entende quanto vai esperar e entra na fila.

De cima para baixo:
1. Cabeçalho: logo redondo + "Barbearia do Zé", ao lado um selo verde "Fila aberta".
   No canto direito, botão pequeno "Entrar" (login).
   Abaixo, linha pequena: ícone de relógio "Hoje: 09:00 – 19:00" e ícone de pin "Rua das Flores, 123".
2. Destaque principal (cartão grande com a cor de destaque):
   - "4 pessoas na fila" (número 4 bem grande)
   - "Espera estimada: ~45 min"
   - linha pequena: "3 barbeiros atendendo agora"
3. Seção "Escolha seus serviços" (pode escolher mais de um):
   lista de cartões selecionáveis com nome, duração (ícone de relógio) e preço à direita.
   Mostre "Corte" e "Barba" SELECIONADOS (borda e check na cor de destaque).
4. Barra fixa no rodapé (sticky): resumo "2 serviços · 50 min · R$ 70,00" e botão grande
   "Entrar na fila".
5. Abaixo dos serviços (rolando): cartão "Fila agora" com lista curta: avatar de iniciais +
   primeiro nome e inicial do sobrenome ("Carlos E.", "Felipe S."...), com selos
   "Em atendimento", "Chamado" e "Aguardando". Não mostrar telefone nem nome completo.
6. Rodapé discreto: "feito com Filux".
```

### C1b: Home com a fila fechada
```
Tela C1b – mesma Home da Barbearia do Zé, mas com a fila FECHADA (pausada para almoço ou fora do horário).
- Selo vermelho "Fila fechada".
- No lugar do destaque principal: ilustração leve + "A fila está fechada agora"
  e "Abrimos novamente às 14:00" (ou "Amanhã às 09:00").
- Lista de serviços visível só para consulta (sem seleção), com preços e duração.
- Sem botão "Entrar na fila". Botão secundário "Ver horários de funcionamento"
  que mostra a semana: Seg–Sex 09:00–19:00, Sáb 08:00–14:00, Dom fechado.
```

### C2: Entrar / Criar conta
```
Tela C2 – Login e cadastro do cliente (celular 390×844).
- Topo: seta "voltar" + logo pequeno da Barbearia do Zé.
- Título: "Para guardar seu lugar na fila".
- Abas segmentadas: "Entrar" | "Criar conta" (mostrar "Criar conta" ativa).
- Campos: Nome, WhatsApp (com DDD, máscara "(11) 91234-5678" e ícone do WhatsApp), Senha
  (com olho para mostrar/esconder).
- Botão principal largo: "Criar conta e entrar na fila".
- Texto pequeno: "Usamos seu WhatsApp para avisar quando sua vez estiver chegando."
- Link: "Esqueci minha senha".
Faça também a variante com a aba "Entrar" ativa (só WhatsApp e Senha).
```

### C3: Recuperar senha
```
Tela C3 – Recuperar senha por código no WhatsApp (celular), em 2 passos lado a lado.
Passo 1: título "Recuperar senha", campo WhatsApp, botão "Enviar código no WhatsApp".
Passo 2: mensagem de sucesso "Enviamos um código de 6 números para (11) 9••••-5678",
6 caixinhas para o código (estilo OTP), campo "Nova senha", botão "Salvar e entrar",
link "Não recebeu? Reenviar em 0:45".
```

### C4: Minha posição na fila
```
Tela C4 – Acompanhamento da fila (cliente, celular), depois que ele entrou.
Atualiza em tempo real. Faça 3 estados lado a lado:

ESTADO A – Aguardando:
- Cabeçalho com logo e nome da barbearia.
- Cartão gigante central: "Você é o" / "3º" (enorme, cor de destaque) / "da fila".
- Abaixo: "Espera estimada ~25 min" e uma barra de progresso ou trilha de 3 bolinhas até "Sua vez".
- Aviso tranquilizador com ícone do WhatsApp: "Pode sair à vontade. Avisamos no seu WhatsApp
  quando faltarem 2 pessoas."
- Cartão "Seus serviços": Corte R$ 40,00, Barba R$ 30,00, Total R$ 70,00.
- Dois botões: "Trocar serviços" (secundário) e "Sair da fila" (texto vermelho).

ESTADO B – Chamado (é a sua vez):
- Tela inteira chamando atenção (fundo âmbar claro), ícone de tesoura grande,
  "É a sua vez!", "Zé Carlos está te chamando", botão "Estou chegando".

ESTADO C – Em atendimento:
- Tela calma: "Em atendimento com Rafael Souza", serviços e total, "Bom corte!".
```

### C5: Trocar serviços
```
Tela C5 – Bottom sheet "Trocar serviços" sobre a tela C4 (celular).
Lista de serviços com seleção múltipla, aviso pequeno "Sua posição na fila não muda,
só o tempo estimado", rodapé com novo total e botão "Salvar alterações".
```

---

## 2. Painel da equipe (desktop 1440×900 + celular 390×844)

### P0: Estrutura geral e login
```
Tela P0 – Estrutura do painel Filux e tela de login.

LOGIN (desktop): metade esquerda com marca Filux e uma frase ("Sua barbearia sem
fila na porta"), metade direita com o formulário: Código da barbearia, Telefone, Senha, botão "Entrar".

ESTRUTURA (use em todas as telas P1–P6):
- Desktop: menu lateral esquerdo fixo (largura ~240px) com logo e nome da barbearia no topo
  e os itens: Atendimento (ícone de fila), Caixa, Clientes, Serviços, Relatórios, Configurações.
  Embaixo do menu: avatar + "Zé Carlos · Dono" e "Sair".
  Barra superior com: título da página, selo "Fila aberta" (verde) e botão "Pausar fila",
  e botão "Modo TV".
- Celular: barra de abas inferior com 5 ícones (Atendimento, Caixa, Clientes, Relatórios, Mais).
  "Mais" abre Serviços e Configurações.
- Barbeiros (não donos) NÃO veem Caixa (fechamento), Relatórios e Configurações. Mostre a
  versão do menu para barbeiro também.
```

### P1: Atendimento / Fila (tela principal do dia a dia)
```
Tela P1 – Atendimento/Fila (painel, desktop 1440×900 e celular). É a tela mais usada:
fica aberta o dia todo no balcão ou no celular do barbeiro.

Topo (ações grandes):
- Botão principal enorme "Chamar próximo" (cor de destaque, ícone de megafone).
- Botão "+ Encaixe" (cliente que chegou sem celular).
- Botão "Pausar fila" / "Abrir fila" e selo de status.
- Resumo em chips: "4 aguardando · próximo a entrar espera ~45 min".

Bloco "Meu atendimento" (destaque, só do barbeiro logado):
- Cartão com "Marcos Vinícius – Chamado há 2 min", serviços "Corte + Barba · 50 min · R$ 65,00",
  botões "Iniciar atendimento" e "Não compareceu".
- Variante em atendimento: cronômetro "em atendimento há 18 min" e botão verde "Finalizar e cobrar".

Lista da fila (ordem de chegada), cada linha com:
posição (círculo), nome completo, ícone indicando se entrou pelo app ou foi encaixe,
serviços + duração + valor, espera estimada, horário que entrou, selo de status,
barbeiro (quando chamado/em atendimento) e ações da linha (Iniciar / Finalizar / Pular).

Coluna direita (desktop): cartões "Atendidos hoje: 14", "Faturado hoje: R$ 812,00",
"Barbeiros": Zé Carlos (chamando), Rafael (em atendimento), Lucas (livre, ponto verde),
e lista "Encerrados hoje" com horário, cliente, barbeiro, valor e selo (Finalizado / Não veio / Saiu).

Alerta opcional no topo (faixa amarela): "2 mensagens de WhatsApp falharam hoje · Ver detalhes".
```

### P1a: Modal Finalizar e cobrar
```
Tela P1a – Modal "Finalizar e cobrar" sobre a tela P1 (desktop: modal central; celular: bottom sheet).
- Título: "Finalizar · João Pedro Alves", com Rafael Souza e duração real "52 min".
- Itens: Corte R$ 40,00, Barba R$ 30,00.
- "+ Adicionar produto" (busca rápida) e mostre 1 produto adicionado: Pomada modeladora R$ 35,00, qtd 1, com - e +.
- Desconto: campo em R$ ou %, alternável.
- Total grande: R$ 105,00.
- Formas de pagamento como botões grandes: Pix, Dinheiro, Débito, Crédito.
- Pagamento dividido: mostre 2 linhas, "Pix R$ 70,00" e "Dinheiro R$ 35,00", e link "+ Dividir pagamento".
- Para Dinheiro: campo "Valor recebido R$ 50,00" e destaque "Troco: R$ 15,00".
- Indicador "Falta R$ 0,00" em verde quando a soma bate.
- Botões: "Confirmar pagamento" (verde, grande) e "Cancelar".
```

### P1b: Modal Encaixe
```
Tela P1b – Modal "Encaixe manual" (cliente que chegou na porta).
Campos: Nome (obrigatório), WhatsApp (opcional, com texto "para avisar quando chegar a vez"),
busca de cliente já cadastrado (autocomplete mostrando "Gabriel Costa · (11) 9••••-1234 · 12 visitas"),
seleção múltipla de serviços com preço, total e tempo, botão "Adicionar à fila".
```

### P2: Caixa
```
Tela P2 – Caixa do dia (painel, desktop e celular).

Estado 1 – Caixa fechado:
cartão central "O caixa está fechado", campo "Troco inicial R$ 100,00", botão "Abrir caixa",
e lista dos últimos fechamentos (data, quem fechou, total, diferença).

Estado 2 – Caixa aberto (principal):
- Topo: "Caixa aberto por Zé Carlos às 08:52" + botões "Venda avulsa" (vender produto sem
  atendimento), "Sangria/Suprimento" e "Fechar caixa" (vermelho com borda).
- 4 cartões: "Total do dia R$ 812,00", "Dinheiro em caixa R$ 252,00 (inclui troco R$ 100,00)",
  "Atendimentos 14", "Ticket médio R$ 58,00".
- Divisão por forma de pagamento: barra horizontal empilhada ou rosca com Pix, Dinheiro, Débito e Crédito, valores e %.
- Tabela "Movimentações": hora, descrição (ex.: "Corte + Barba · Carlos Eduardo · Rafael",
  "Venda avulsa · 2× Refrigerante", "Sangria · pagamento fornecedor"), forma de pagamento (ícone + nome),
  valor (verde para entrada, vermelho para saída), e menu "…" (ver recibo / estornar).
- Filtros rápidos por forma de pagamento.
```

### P2a: Modal Fechar caixa
```
Tela P2a – Modal "Fechar caixa".
- Esperado em dinheiro: R$ 252,00 (troco inicial R$ 100,00 + entradas R$ 152,00 − saídas R$ 0,00).
- Campo "Contado na gaveta" R$ 250,00 → destaque "Diferença: −R$ 2,00" em vermelho.
- Resumo das outras formas (Pix, Débito, Crédito) só para conferência.
- Campo "Observações".
- Botões "Confirmar fechamento" e "Voltar".
```

### P2b: Venda avulsa
```
Tela P2b – Modal "Venda avulsa" (sem atendimento): grade de produtos com foto/ícone, preço e
estoque ("3 em estoque" em âmbar quando baixo), carrinho lateral com quantidades, total e
mesma escolha de pagamento da tela P1a.
```

### P3: Relatórios (só dono)
```
Tela P3 – Relatórios (painel, desktop e celular).
- Topo: seletor de período em chips (Hoje, 7 dias, 30 dias, Este mês, Personalizado com calendário)
  e botões "Exportar Excel" e "Exportar PDF".
- KPIs em cartões com variação contra o período anterior (seta verde/vermelha):
  Faturamento R$ 18.450,00 (+12%), Atendimentos 312 (+8%), Ticket médio R$ 59,13,
  Clientes novos 41, Taxa de não comparecimento 4%.
- Gráfico de barras: faturamento por dia, empilhado por forma de pagamento.
- Rosca: Pix x Dinheiro x Débito x Crédito, com valores e %.
- Ranking "Serviços mais vendidos" (barras horizontais: Corte + Barba 128, Corte 97...).
- Ranking "Produtos mais vendidos".
- Mapa de calor "Horários de pico" (dias da semana × horas, células mais escuras = mais clientes).
- Tabela "Por barbeiro": atendimentos, faturamento, ticket médio, tempo médio de atendimento.
```

### P4: Clientes
```
Tela P4 – Clientes (painel, desktop e celular).

Lista:
- Busca por nome ou WhatsApp, filtros (Todos, Frequentes, Sumidos há +30 dias, Novos).
- Tabela: avatar de iniciais, nome, WhatsApp, nº de visitas, última visita ("há 12 dias"),
  total gasto, serviço favorito.

Detalhe do cliente (painel lateral à direita no desktop, tela cheia no celular):
- Cabeçalho: "João Pedro Alves", WhatsApp com botão "Abrir conversa", cliente desde 03/2026.
- Cartões: 23 visitas, R$ 1.380,00 gastos, ticket médio R$ 60,00, frequência "a cada 18 dias".
- Linha do tempo de atendimentos: data, serviços, barbeiro, valor, forma de pagamento,
  e selos para "Não compareceu".
- Campo "Observações" (ex.: "Prefere máquina 2 nas laterais").
```

### P5: Serviços e Produtos
```
Tela P5 – Serviços e Produtos (painel, desktop e celular), com 2 abas.

Aba Serviços:
- Lista arrastável (ícone de alça para reordenar, porque é a ordem que o cliente vê na Home),
  cada item: nome, duração, preço, interruptor "Ativo" e menu "…".
- Botão "+ Novo serviço".
- Modal de edição: nome, descrição curta opcional, preço, duração (chips 10/20/30/40/50/60 min
  + personalizado), ativo.
- Dica lateral: "A duração é usada para calcular o tempo de espera da fila."

Aba Produtos:
- Grade/tabela: foto, nome, preço, estoque (selo âmbar "Estoque baixo" quando ≤ 3), ativo.
- Botão "+ Novo produto" e ação rápida "Ajustar estoque" (+/−).
```

### P6: Configurações (só dono)
```
Tela P6 – Configurações (painel, desktop e celular). Navegação interna por abas ou submenu:
Loja · Funcionamento · Equipe · WhatsApp · Mensagens · Fila.

Loja:
- Logo (upload com preview redondo), nome, endereço, telefone, Instagram.
- Cor de destaque (paleta de 8 cores + seletor) com PREVIEW ao vivo de um mini celular mostrando a Home do cliente.
- Link da barbearia com botão "Copiar" e QR Code grande com botão "Baixar para imprimir" (cartaz A4).

Funcionamento:
- Tabela semanal: cada dia com interruptor aberto/fechado, horário de abertura e fechamento,
  e "Intervalo" opcional (ex.: almoço 12:00–13:00).
- Opções: "Abrir a fila automaticamente no horário de abertura", "Parar de aceitar clientes
  X minutos antes de fechar".
- Feriados/dias fechados (lista com datas).

Equipe:
- Lista: Zé Carlos (Dono, atende), Rafael (Barbeiro), Lucas (Barbeiro), com interruptor
  "Atendendo hoje" e convite "+ Adicionar barbeiro" (nome, telefone, senha provisória, papel).

WhatsApp:
- Cartão de status: ícone do WhatsApp, "Conectado" (ponto verde), número da instância.
- Campos: URL da send-api, ID da instância, Token (campo de senha "••••••• configurado").
- Botões "Salvar" e "Enviar mensagem de teste" (com campo do número).
- Histórico das últimas mensagens: tipo, cliente, horário, status (Enviada / Na fila / Falhou)
  e botão "Reenviar" nas que falharam, com o erro em vermelho.

Mensagens:
- Lista dos 6 modelos (Entrou na fila, Sua vez está chegando, É a sua vez, Não compareceu,
  Recibo, Código de recuperação). Ao lado de cada editor, um PREVIEW em balão verde estilo
  WhatsApp com o texto já preenchido. Chips clicáveis para inserir variáveis {nome}, {posicao},
  {tempo}, {link}, {total}. Botão "Voltar ao padrão".

Fila:
- "Avisar o cliente quando faltarem [2] pessoas ou [20] minutos (o que vier primeiro)".
- Tolerância para chamado: "[5] minutos".
```

### P7: Modo TV
```
Tela P7 – Modo TV (tela 1920×1080, para uma TV na parede da barbearia, fundo escuro).
- Topo: logo e nome da barbearia, relógio grande, selo "Fila aberta · espera ~45 min".
- Esquerda "Atendendo agora": cartões grandes com nome do cliente (primeiro nome + inicial)
  e barbeiro; o "Chamado" pisca suavemente na cor de destaque: "MARCOS V. → Zé Carlos".
- Direita "Próximos": lista numerada 1º–8º com nome e tempo estimado.
- Rodapé: QR Code + "Entre na fila pelo celular: filux.com.br/b/barbearia-do-ze".
Letras enormes, legíveis a 5 metros.
```

---

## 3. Checklist de entrega

| Código | Tela | Formatos |
|---|---|---|
| C1, C1b | Home do cliente (aberta / fechada) | celular |
| C2 | Entrar / Criar conta | celular |
| C3 | Recuperar senha | celular |
| C4 | Minha posição (3 estados) | celular |
| C5 | Trocar serviços | celular |
| P0 | Login + estrutura (menu dono e barbeiro) | desktop + celular |
| P1, P1a, P1b | Atendimento, Finalizar e cobrar, Encaixe | desktop + celular |
| P2, P2a, P2b | Caixa, Fechar caixa, Venda avulsa | desktop + celular |
| P3 | Relatórios | desktop + celular |
| P4 | Clientes (lista + detalhe) | desktop + celular |
| P5 | Serviços e Produtos | desktop + celular |
| P6 | Configurações (6 abas) | desktop (+ celular de 1 aba) |
| P7 | Modo TV | 1920×1080 |

> Nota de implementação: algumas telas pedem coisas que o sistema ainda não tem (caixa com
> sangria/troco, horários de funcionamento, observações do cliente, cadastro de equipe e
> serviços pelo painel, relatórios, upload de logo). Elas entram nas Fases 3–5 do PLANO.md,
> e eu implemento junto quando recriar as telas a partir das suas imagens.

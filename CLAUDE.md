# Loja Sistema — contexto para o Claude

Sistema de gestão (PDV + retaguarda) para pequenas lojas de varejo de moda, pensado como SaaS multi-empresa.
Primeira cliente: loja de moda praia (biquíni, maiô, saída de praia, bolsas, acessórios). Vende no balcão, Instagram e WhatsApp.
Usuários finais: funcionários sem conhecimento técnico → telas simples, botões grandes, uma ação por tela.

## Como trabalhar com o Samuel

- Responder sempre em **português do Brasil**, direto.
- Samuel é analista de BI / engenheiro de dados (domina T-SQL, Power BI, Python). **Não** conhece Node, React, Supabase, Git CLI nem deploy.
  - Explicar cada comando antes de rodar, curto, em português.
  - Dizer o que ele precisa fazer fora do terminal (criar conta, copiar chave, clicar).
- Uma etapa por vez: implementar → rodar → validar → mostrar como testar → commit com mensagem clara em português.
- **Antes de qualquer comando que altere o banco remoto** (`supabase db push`, `db reset`, etc.): explicar o que muda e pedir confirmação.
- Decisão de negócio em aberto → **perguntar**, não inventar.
- Nunca commitar `.env.local` nem chaves. `.env.example` sim.

## Stack

- **Banco:** Postgres no Supabase (projeto na nuvem, região São Paulo). Sem Docker: Supabase CLI via `npx supabase`, ligado ao projeto remoto de desenvolvimento.
- **Migrations:** `supabase/migrations/`, versionadas no Git. Toda mudança de banco é migration — nunca alterar pelo painel.
- **App:** React + Vite + TypeScript na pasta `app/` (um app só para PDV e retaguarda; PWA depois). **Visual (5a):** Tailwind v4 + shadcn/ui (`app/src/components/ui`, `components.json`) + ícones Lucide + gráficos Recharts + fonte Inter; tema areia/branco/cinza claro em `app/src/index.css`. Telas antigas ficam dentro de `.legado` (`app/src/legado.css`, já com a paleta areia) até serem redesenhadas. Atalho de import `@/` = `app/src/`. Configuração em `app/.env.local` (URL + chave **publishable**; nunca a secret/service_role). Tipos do banco em `app/src/lib/database.types.ts` — regerar a cada migration.
- **Auth:** Supabase Auth (e-mail/senha).
- **Hospedagem:** Cloudflare **Worker com arquivos estáticos** (Workers Builds ligado ao GitHub; cada push na `main` publica). Configuração em `app/wrangler.jsonc` (nome `bip`, pasta `dist`, modo app de uma página); cabeçalhos em `app/public/_headers`. No painel: raiz `app`, build `npm run build`, deploy `npx wrangler deploy`, variáveis de build `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
- **Repositório:** GitHub `samuelpedroalves99/loja-sistema`.

## Princípios (não negociáveis)

1. **Multi-empresa desde o dia 1.** Toda tabela de negócio tem `empresa_id`. Isolamento por RLS usando `auth.uid()` + tabela `usuario_empresa` (perfil: gerente/vendedor).
2. **Estoque é livro de movimentos por local** (`movimento_estoque`: entrada, venda, devolução, ajuste, estorno, transferência). Saldo é sempre derivado (view). Nunca existe saldo digitado.
3. **Nada se apaga.** Cancelamento = estorno. Fora de linha = `ativo = false`. Toda tabela tem `criado_em`, `criado_por`; editáveis também `atualizado_em`, `atualizado_por`.
4. **Regra crítica mora no banco.** Finalizar/cancelar venda, abrir/fechar caixa, gerar códigos, registrar entrada = funções `plpgsql` transacionais chamadas via RPC. O front só chama.
5. **Preço com vigência** (`preco.inicio`/`fim`), por produto. A venda grava preço e custo praticados.
6. **Transacional separado do analítico.** Relatórios leem views.
7. **Integrações idempotentes** (futuro: pedidos do site, extratos).

## Convenções

- Tabelas e colunas em **português, snake_case**, singular (`venda`, `venda_item`).
- PK `id uuid default gen_random_uuid()`.
- SQL legível e comentado; cabeçalho explicando o objetivo de cada migration/função.
- Funções de regra de negócio: `security definer` só quando necessário, sempre validando a empresa do usuário; `set search_path = public`.
- Migrations: nome `AAAAMMDDHHMMSS_descricao.sql` (gerado por `npx supabase migration new descricao`).

### Regras de código de produto

- **Sigla da loja:** 3 letras, única no sistema, definida pelo administrador em `criar_empresa(nome, email, gerente, sigla)` (vazio = 3 primeiras letras do nome). Shop Be = `SBE`. Não muda.
- **Código da venda (para a cliente):** sigla + 6 dígitos sorteados, único na loja, gerado por gatilho, não muda. Ex.: `SBE-482913`. O `numero` sequencial continua por dentro (gerente, relatórios). Na troca/busca basta digitar os 6 números.
- **Código de categoria:** 2 dígitos (Biquíni = 01); **código de cor:** 2 dígitos (3 após 99). Em branco = próximo livre. Só mudam enquanto nenhum produto/SKU os usa.
- **Referência:** código da categoria + sequência de 4 dígitos por empresa e categoria. Ex.: `010012`.
- **SKU:** `referencia-codigocor-tamanho`. Ex.: `010012-01-M`. Um SKU por produto × cor × tamanho.
- **EAN-13 interno:** `2` + código da empresa (3 dígitos) + sequência (8 dígitos) + dígito verificador GS1. Gerado no banco a partir de sequence.
- EAN de fábrica adicional vai em `sku_codigo_barras`.

## Modelo de dados (MVP)

Todas com `id`, `empresa_id`, auditoria.

- `empresa` (codigo 001–999, sigla de 3 letras + parâmetros do gerente: prazo_troca_dias, validade_vale_troca_dias, parcelas_max, devolucao_em_dinheiro, qtd_confirmacao, pin_max_erros, pin_bloqueio_min, autorizacao_validade_min), `local` (loja/depósito/site), `usuario_empresa` (user_id **opcional**, codigo_vendedor 4 dígitos opcional — um dos dois obrigatório, empresa_id, nome, perfil gerente/vendedor, desconto_max_pct, ativo)
- `usuario_pin` (hash do PIN, erros seguidos, bloqueado_até) — tabela separada, **sem acesso do app**; só funções do banco leem
- `terminal` (caixa ligado a um aparelho: caixa_id, aparelho_id, ativo, operador_id atual) — só gerente lê
- `administrador` (admin master), `aparelho` (aparelhos liberados; token só como hash), `aparelho_sessao` (sessão do login da loja → aparelho, ambiente, gerente, validade da Gestão), `acesso_registro` (registro de acessos); `usuario_empresa.eh_admin`, `empresa.login_usuario`/`login_user_id`
- `tamanho` (nome, ordem), `categoria` (nome, codigo), `categoria_tamanho` (grade), `cor` (nome, codigo), `fornecedor` (nome, documento CPF/CNPJ opcional), `colecao` (nome)
- `produto` (referencia, descricao, categoria_id, fornecedor_id, colecao_id, ativo)
- `sku` (produto_id, cor_id, tamanho_id, codigo_sku, ean, ativo), `sku_codigo_barras`
- `preco` (produto_id, preco_venda, custo, inicio, fim) — sem preço por SKU; view `preco_vigente` (sem custo)
- `contador` (numeradores internos por empresa: referência por categoria, EAN) — sem acesso do app
- FKs compostas `(empresa_id, id)` entre tabelas de negócio: nada aponta para cadastro de outra empresa
- `movimento_estoque` (sku_id, local_id, tipo, quantidade ±, custo_unit, documento_tipo, documento_id, motivo, observacao) — views `saldo_estoque` e `estoque_consulta`
- `entrada` + `entrada_item`, `balanco` + `balanco_item`, `transferencia` + `transferencia_item`
- `caixa` (terminal, local_id), `caixa_sessao`, `caixa_movimento` (abertura/suprimento/sangria), `caixa_fechamento` (contado, esperado, diferença — só gerente)
- `cliente` (nome, telefone, cpf — opcional na venda)
- `venda` (numero por empresa, codigo para a cliente `SBE-482913`, sessao_id, local_id, canal, status aberta/finalizada/cancelada, vendedor_id, cliente_id, valor_bruto, desconto_itens, desconto_venda, total, troco, desconto_autorizado_pct), `venda_item` (preço e custo da inclusão, desconto, status ativo/cancelado), `venda_pagamento` (forma, valor, parcelas, status, vale_id)
- `devolucao` + `devolucao_item` (troca pelo número da venda; destino estoque/avaria), `vale_troca` (código, cliente, validade) + `vale_movimento` (emissão/uso/estorno_uso); view `vale_saldo`
- `autorizacao` (quem pediu, gerente que autorizou, quando, ação, documento, motivo)

## Regras de negócio

### Preço
- O preço é do **produto** e vale para todas as cores e tamanhos. Não existe preço por SKU.
- Produto pode ser cadastrado sem preço, mas **não pode ser vendido sem preço** (o PDV e o banco bloqueiam).
- Preço novo vale **sempre a partir de agora** (sem agendamento): `definir_preco` encerra o atual e abre o novo. Promoção = trocar o preço e depois trocar de volta.
- **Custo obrigatório** junto com o preço. **Só gerente vê custo**: o app não tem permissão na coluna `preco.custo`; gerente lê por `precos_com_custo()`.

### Catálogo
- Coleção é **lista cadastrada** (tabela `colecao`), não texto livre.
- Fornecedor: nome (obrigatório) + CPF/CNPJ (opcional, guardado só com números).
- Códigos de categoria/cor (números) e nome de tamanho só mudam enquanto nenhum produto/SKU os usa.
- Produto nasce por `criar_produto` (gera referência); SKUs por `gerar_skus` (todas as combinações cor × tamanho da grade; pula as existentes). A categoria do produto não muda.

### Perfis (só dois; não existe "dono")
- **Vendedor:** abre caixa, vende, aplica desconto até o próprio limite, consulta estoque.
- **Gerente:** tudo do vendedor + cadastro de produto, preço, entrada, balanço, usuários, relatórios.

### Acesso: login da loja + PIN/código (Etapa 5b; liberação de aparelho removida na 6f)
- **Três tipos de login:** (1) **admin master** (Samuel, e-mail) — `tornar_admin(email)` só pelo SQL Editor; `admin_sincronizar()` cria para ele uma linha `eh_admin` de gerente em toda loja ativa; tudo que faz fica em nome "admin"; não aparece em Equipe nem na lista de gerentes do PIN; ninguém o altera pelas telas. (2) **login pessoal** por e-mail (gerente de casa; opcional). (3) **login da loja** (aba Loja: `shopbe` + senha).
- **Login da loja:** por baixo é o usuário Auth `<usuario>@lojas.selling.app` (domínio técnico; ninguém digita). Criar: painel Supabase → Authentication → Add user (Auto Confirm) → `select definir_login_loja(<empresa>, 'shopbe');`. A senha só muda por `trocar_senha_loja(empresa, pin, nova)` (gerente com PIN; admin sem PIN; ≥8 com letras e números) — derruba **todas** as outras sessões da loja. Gatilho `protege_login_loja` em `auth.users` bloqueia troca por fora.
- **Sem liberação de aparelho (6f, decidido em 2026-12-14):** o celular "esquecia" a liberação e duplicava aparelhos. Agora qualquer aparelho entra com o login da loja; a proteção é **quem entra** (código da vendedora no Caixa, PIN do gerente na Gestão). Por baixo o aparelho continua existindo (venda única por aparelho): o app gera a chave (64 hex), guarda no `localStorage` + cookie `bip_aparelho` (reserva) e `loja_estado(token, nome)` registra sozinho na 1ª vez (nome tipo "Celular Android · Chrome"; banco guarda só o hash). **Sem ambiente o aparelho não lê nada** (`empresas_do_usuario` exige modo). Gestão › Caixas e aparelhos lista os **aparelhos conectados**: renomear e **Desconectar** (`desligar_aparelho` derruba o login da loja nele). `liberar_aparelho` ainda existe no banco (só testes usam).
- **Caixa do aparelho:** loja com **um caixa só** → o aparelho entra nele sozinho; com mais → escolhe na 1ª vez (`escolher_caixa`) e lembra. Gerente ainda pode ligar/tirar em Caixas.
- **Horário do caixa** (`empresa.caixa_abre`/`caixa_fecha`, `definir_horario_caixa`; nulo = sem trava; pode passar da meia-noite): fora dele não entra código de vendedora nem abre venda (hint `fora_do_horario`). Gestão funciona sempre.
- **Trocar código da vendedora:** gerente na Equipe (`trocar_codigo_vendedor`), o antigo para na hora. Sorteio evita códigos fáceis (1111, 1234, 9876).
- **Ambientes no aparelho:** **Gestão** = gerente escolhe o nome + **PIN de 6** (`entrar_gestao`); vale 10 min e renova com uso (`manter_gestao`); parada 10 min tranca (hint `gestao_trancada`). **Caixa** = aparelho ligado a um caixa (`terminal.aparelho_id`), `entrar_caixa`; vendedora pelo **código de 4** (`identificar_vendedor`). `sair_ambiente` volta à escolha.
- **Travas:** `acesso_registro` grava conexões, aparelhos novos, entradas, trocas de código, códigos e PINs (certos e errados) — gerente lê. **10 erros em 15 min** travam a sessão/aparelho por 15 min mesmo com PIN certo. Alerta de erros nas últimas 24 h na tela.
- **Vendedor** não tem e-mail: `cadastrar_vendedor` sorteia **código de 4 dígitos** (único, nunca muda). **Gerente sem e-mail:** `cadastrar_gerente(empresa, nome, pin6)` (também ganha código). Gerente que vende gera código (`gerar_codigo_vendedor`).
- `usuario_atual(empresa)` é o ponto único de identidade: aparelho em Caixa → **operador** (sem operador → `operador_obrigatorio`); em Gestão → gerente do PIN; sem ambiente → `ambiente_obrigatorio`.
- O terminal só opera **o próprio caixa** (`validar_caixa_do_terminal`), inclusive sangria, suprimento e reabertura (6c).
- **Vários aparelhos por caixa (6c, decidido em 2026-12-12):** PC e celulares das vendedoras vendem no **mesmo caixa** (uma gaveta, uma abertura, um fechamento). `vincular_caixa` **adiciona** o aparelho (se era de outro caixa, sai dele); `desvincular_aparelho` tira um. Cada aparelho tem a própria vendedora (`terminal.operador_id`). Fechar o caixa tira a vendedora de todos os aparelhos dele.
- Risco aceito: quem souber o código de uma colega pode vender em nome dela (afeta só a atribuição da venda).
- No app: `supabasePessoa` (e-mail) e `supabaseLoja` (= `supabaseCaixa`, `storageKey: 'loja.caixa'`). `supabase` é um proxy que aponta para a loja quando a Gestão está aberta num aparelho (`usarClienteDaLoja`), para as telas da Gestão servirem aos dois casos. Estado da loja em `lib/caixa.tsx` (`useLoja`); telas em `paginas/loja/`.
- Login anônimo **não é mais usado** (pode ser desligado no painel; `preparar_terminal`/`ativar_terminal` removidas).

### Autorização do gerente (PIN)
- Cada gerente tem um PIN numérico de autorização, guardado **só como hash** (pgcrypto/bcrypt), nunca em texto.
- **No computador do caixa é sempre PIN.** Gerente logado por e-mail (fora do caixa) age sem PIN: `autorizar_como_gerente(empresa, acao, motivo)` gera a autorização em nome dele (motivo obrigatório) e a tela passa o `autorizacao_id` à operação.
- Exigem autorização de gerente: **fechamento de caixa, sangria, suprimento, devolução, troca, cancelamento de cupom inteiro (com peças), desconto acima do limite do vendedor, venda sem saldo, reabertura de caixa.**
- Toda autorização grava: quem pediu, qual gerente autorizou, quando, o quê (ação + documento) e o **motivo (texto obrigatório)**.
- Fluxo: o operador escolhe o **nome do gerente** numa lista e o gerente digita o PIN (PIN não precisa ser único).
- **5 erros seguidos** bloqueiam o PIN daquele gerente por **15 minutos** (parâmetros da empresa: 3–10 erros, 5–120 min).
- PIN de **6 dígitos** numéricos (PINs antigos de 4 seguem valendo até trocar). O gerente cadastra/troca o próprio PIN logado (`definir_meu_pin(empresa, novo, atual)`). **Trocar exige o PIN atual** (errar conta erro e bloqueia, devolve `ok=false`); novo ≠ atual; o 1º cadastro não pede o atual. `tenho_pin(empresa)` diz à tela se pede o atual.
- O gerente **pode autorizar a própria ação** (solicitante = gerente), sempre com PIN e motivo.
- PIN errado não dá erro (raise) na função: devolve `ok=false`, senão o rollback apagaria a contagem de erros.
- Uso: a tela chama `autorizar_com_pin` → recebe `autorizacao_id` → passa para a operação, que chama `consumir_autorizacao`: mesma ação, mesmo solicitante, não usada, **validade de 5 minutos** (parâmetro da empresa, 1–30 min). Depois de consumida não serve de novo.

### Empresas e usuários
- **Só o administrador (Samuel) cria empresa**, pelo SQL Editor: `select criar_empresa('Nome', 'email@gerente', 'Nome do gerente', 'SIG');` (sigla de 3 letras). Cria empresa + local "Loja" + primeiro gerente. Não existe autocadastro de empresa.
- A pessoa cria o próprio login antes; o gerente a vincula pelo e-mail (`adicionar_usuario`) informando perfil e limite de desconto. Gerente sempre tem limite 100%.
- A empresa nunca fica sem gerente ativo (`alterar_usuario` bloqueia). **Ninguém desativa nem muda o próprio perfil** (pode mudar nome/desconto).

### Estoque
- Entrada: rascunho → finalizada (gera movimentos) ou cancelada. Cancelar finalizada = **estorno**; recusado se a mercadoria já saiu do local. Custo médio não é recalculado no cancelamento.
- **Custo médio ponderado** por produto (todos os SKUs e locais) a cada entrada finalizada: `(saldo × custo atual + valor entrada) / (saldo + qtd)`; saldo ≤ 0 → custo da entrada. Abre preço novo com o mesmo preço de venda. Produto sem preço: custo não é gravado (a função devolve a lista para a tela avisar).
- Balanço: **parcial ou total, escolhido ao abrir**. Total zera o que não foi contado. Diferença contra o saldo **na hora de finalizar**. Um balanço aberto por local. Cada bipe soma 1 na contagem.
- Transferência entre locais: imediata; nunca deixa a origem negativa. Desfazer = transferir de volta.
- Ajuste avulso: motivo obrigatório (perda, avaria, furto, brinde, uso_interno, outro; "outro" exige observação). Nunca deixa saldo negativo.
- Saldo negativo só pela venda sem saldo autorizada com PIN.
- Tudo é do gerente; vendedor só consulta saldo. Vendedor não vê entradas nem `custo_unit`. **O app não lê `movimento_estoque.custo_unit` (nem o gerente)**: valorização de estoque/perdas virá por função/view de relatório só para gerente.
- Exceção ao "nada se apaga": linha de entrada em rascunho e de balanço aberto pode ser removida (ainda não gerou movimento).
- `travar_estoque(sku, local)`: trava por SKU+local; toda função que tira estoque (inclusive venda) deve usá-la.

### Códigos da empresa e grades
- Cada empresa recebe um **código sequencial de 3 dígitos** (001, 002…) na criação, usado no EAN interno.
- **Grade de tamanhos por categoria**, configurável (tabela). Padrão inicial: PP, P, M, G, GG, U (único). Numeração (34, 36…) pode vir depois.

### Troca e vale-troca
- Troca por `registrar_devolucao`: operadora informa o **número da venda** e as peças; cada peça **volta ao estoque** ou é **avaria** (entra e sai como ajuste `avaria`). Sempre com PIN (`troca`; `devolucao` se for em dinheiro) + motivo.
- A cliente recebe **crédito de troca** (vale) = o que **efetivamente pagou** pela peça (preço − desconto do item − rateio do desconto do cupom). Usado como **forma de pagamento `credito_loja`**, em uma ou mais compras, completando com outra forma se faltar.
- Crédito **ligado à cliente** (nome + telefone obrigatórios; cria cadastro se a venda não tinha). Achado pelo **código de 8 caracteres** impresso (sem I, L, O, 0, 1) ou pelo **telefone**. Saldo = soma dos movimentos; reserva o que já está em vendas abertas.
- **Devolução em dinheiro: desligada por padrão** (parâmetro `devolucao_em_dinheiro`); se ligada, sai da gaveta de um caixa aberto (`caixa_movimento` tipo `devolucao_dinheiro`).
- **Prazo de troca** padrão **30 dias**; fora do prazo só com liberação do gerente (`p_liberar_fora_prazo`, fica marcado). Hint `fora_do_prazo`; sem cliente, hint `cliente_obrigatorio`.
- **Validade do vale** padrão **90 dias** a partir da emissão; vencido não é aceito.
- Não troca mais peças do que restam na linha. Venda cancelada devolve o crédito usado (`estorno_uso`). Venda que já teve troca não pode ser cancelada.

### Parâmetros da empresa (tela do gerente)
- Só gerente altera (RLS). Prazo de troca, validade do vale, parcelas máx., devolução em dinheiro, quantidade que pede confirmação (2–100), erros de PIN (3–10), bloqueio do PIN (5–120 min), validade da autorização (1–30 min). Limites de segurança validados no banco.

### Caixa e canais
- **Toda venda exige caixa aberto**, qualquer canal (loja, Instagram, WhatsApp). O canal só diferencia nos relatórios.
- Caixa **por terminal** (cadastrado pelo gerente, ligado a um local). Uma sessão aberta por terminal; qualquer membro ativo abre, vende e fecha — **caixa do dia:** abrir pede só o código de quem abre + troco (**sem PIN**); fechar exige PIN do gerente (`fechar_caixa` com `p_autorizacao_id`, ação `fechar_caixa`) e deixa o PC sem ninguém identificado. Estoque da venda sai do local do caixa.
- Fechamento às cegas: informa **só o dinheiro** contado. `fechar_caixa` devolve só o nº da sessão. Esperado e diferença são gravados e **só o gerente vê** (vendedor também não lê `caixa_movimento`).
- Dinheiro esperado = abertura + suprimentos − sangrias (+ vendas em dinheiro − troco, a partir da etapa de venda: recriar `caixa_dinheiro_esperado`).
- Suprimento e sangria: PIN + motivo. Reabertura: PIN; só a última sessão do terminal; fechamento anterior fica no histórico (`vigente = false`).
- `fechar_caixa` recusa se houver venda aberta na sessão (hint `venda_em_andamento`).

### Venda
- Cupom montado por RPC: `abrir_venda`, `alterar_venda` (canal/cliente), `incluir_item`, `cancelar_item`, `aplicar_desconto_item`, `aplicar_desconto_venda`, `registrar_pagamento`, `cancelar_pagamento`, `finalizar_venda`, `cancelar_venda`.
- **Venda nasce na 1ª peça (6e):** a tela de venda abre sem venda no banco; `abrir_venda` só é chamada ao bipar a primeira peça. Venda sem peça e sem pagamento é descartada sozinha no fechamento (`descartar_vendas_vazias`).
- **Vendas em aberto (6e):** venda com peças em outro aparelho do mesmo caixa aparece em "Vendas em aberto" (tela inicial, histórico e antes de fechar) com **Entrar na venda** (`vendas_em_aberto()`, `assumir_venda`): ela passa para este aparelho; o outro vê "Esta venda foi assumida por outro aparelho" (hint `venda_de_outro_aparelho`). O caixa não fecha com venda com peças aberta.
- **Voltar do celular (6e):** `lib/voltar.ts` — o botão voltar fecha a janela/volta uma tela (`useVoltar`); na tela inicial, "Toque de novo para sair" e o 2º toque em 2 s sai.
- **Vendedor da venda = quem a abriu (código digitado).** **Venda única (5d, por aparelho desde a 6c):** uma venda em andamento **por aparelho** (`venda.terminal_id`; índice `venda_uma_aberta_por_terminal_uk`; `abrir_venda` recusa com hint `venda_em_andamento` e a tela retoma a venda pela `minha_venda_aberta()`). Um aparelho não mexe nem cancela a venda aberta de outro (`conferir_venda_do_aparelho`); venda de aparelho desligado/tirado do caixa é assumida pelo próximo aparelho do caixa que abrir a tela. Sem "venda em espera": sem peça, Esc/Sair descarta (cancela sem PIN); com peça, só paga ou cancela com PIN.
- Cliente: **cadastro opcional** (nome, telefone, CPF opcional); qualquer membro cadastra.
- Pagamentos: **dinheiro, débito, crédito, Pix, link de pagamento** e **crédito de troca** (`credito_loja`). Parcelas só em crédito e link (até `parcelas_max`).
- Item: código pode ser EAN, código SKU ou código de fábrica. Cada inclusão = nova linha. Preço e custo gravados na inclusão.
- Estoque baixa **só ao finalizar**, do local do caixa, com `travar_estoque`. Sem saldo: PIN por linha (na inclusão) — se o saldo acabar enquanto a venda está aberta, a finalização para com hint `sem_saldo`.
- Desconto: o maior % já aprovado na venda (limite de quem aplicou ou PIN) fica em `desconto_autorizado_pct`; só pede PIN de novo se o % subir.
- **Tirar peça do cupom aberto: sem PIN e sem motivo** (decidido em 2026-12-12; migration `20261212223959_cancelar_item_sem_pin.sql`): a linha fica riscada com quem tirou e quando.
- Cancelar cupom aberto: sem itens ativos → sem PIN; com itens → PIN.
- **Cancelar venda finalizada: a qualquer tempo, pelo número, com PIN + motivo + um caixa aberto que devolve.** Estoque volta (estorno); dinheiro líquido (dinheiro − troco) sai da gaveta do caixa que devolve (`caixa_movimento` tipo `estorno_venda`). Cartão/Pix/link: devolução fora do sistema, só registro.
- Hints de erro para a tela: `confirmar_quantidade`, `sem_saldo`, `desconto_acima_limite`, `pin_obrigatorio`, `venda_em_andamento`, `fora_do_prazo`, `cliente_obrigatorio`.

### Desconto
- No item ou no total do cupom, em R$ ou em %.
- O limite do vendedor (`desconto_max_pct`) vale sobre o **desconto total da venda ÷ subtotal**. Acima disso, só com PIN.

### Travas contra erro do operador (todas validadas nas funções do banco)
- Não vende sem caixa aberto, sem preço ou sem saldo (sem saldo só com PIN).
- Desconto nunca deixa item ou total negativo e nunca passa de 100%.
- Pagamentos fecham **exatamente** o total; troco só em dinheiro.
- Parcelas só no crédito, com limite configurável por empresa (padrão 12x).
- Quantidade acima de 10 (parâmetro `qtd_confirmacao`) no mesmo item pede confirmação.
- Fechamento de caixa às cegas: o vendedor não vê o esperado antes de informar o contado.
- Caixa não fecha com venda em andamento.
- Nada se apaga: cancelamento vira estorno com rastro.
- **Mesmo chamando a API direto, ninguém burla:** o cupom é montado no banco via RPC (abrir venda, incluir/cancelar item, desconto, pagamento, finalizar); escrita direta nas tabelas de venda/estoque/caixa é bloqueada por RLS.

## Comandos

```bash
# Supabase (CLI via npx, sem Docker)
npx supabase login                         # abre o navegador para autenticar
npx supabase link --project-ref <ref>      # liga a pasta ao projeto remoto
npx supabase migration new <descricao>     # cria arquivo de migration vazio
# ATENÇÃO: sem --remote o CLI tenta um banco local (Docker), que não usamos.
npx supabase db push --remote --dry-run    # mostra o que seria aplicado (não altera nada)
npx supabase db push --remote              # APLICA no remoto — pedir confirmação antes
npx supabase db query --remote --read-only "select ..."   # consulta só leitura
npx supabase db query --remote --yes -f supabase/testes/<arquivo>.sql   # roda teste (os testes se desfazem sozinhos)
npx supabase db advisors --remote          # verificador de segurança/desempenho do Supabase
npx supabase gen types typescript --remote > app/src/lib/database.types.ts   # depois de cada migration

# App (rodar dentro da pasta app/)
npm install          # instala as dependências (1ª vez ou quando mudar o package.json)
npm run dev          # abre o app em http://localhost:5173 (para com Ctrl+C)
npm run build        # confere os tipos e gera a versão final em app/dist
npm run lint         # verificador de código
```

## Status

- [x] Etapa 0 — repositório, CLAUDE.md, `supabase init`.
- [x] Etapa 2a — empresa, local, usuários, PIN, autorizações, RLS. Migration `20261210190151_empresa_usuarios_autorizacao.sql` **aplicada no `loja-dev`** em 2026-12-10. Teste `supabase/testes/etapa_2a_empresa_usuarios.sql`: 32/32 ok.
- [x] Etapa 2b — catálogo. Migration `20261210194835_catalogo.sql` **aplicada no `loja-dev`** em 2026-12-10. Teste `supabase/testes/etapa_2b_catalogo.sql`: 36/36 ok (2a segue 32/32).
- [x] Etapa 2c — estoque. Migration `20261210195849_estoque.sql` **aplicada no `loja-dev`** em 2026-12-10. Teste `supabase/testes/etapa_2c_estoque.sql`: 31/31 ok (2a 32/32, 2b 36/36).
- [x] Etapa 2d — caixa. Migration `20261210200932_caixa.sql` **aplicada no `loja-dev`** em 2026-12-10. Teste `supabase/testes/etapa_2d_caixa.sql`: 27/27 ok (2a 32, 2b 36, 2c 31 — todos ok).
- [x] Etapa 2e — venda. Migration `20261210202740_venda.sql` **aplicada no `loja-dev`** em 2026-12-10. Teste `supabase/testes/etapa_2e_venda.sql`: 35/35 ok (2a 32, 2b 36, 2c 31, 2d 27 — todos ok).
- [x] Etapa 2f — troca, crédito de troca e parâmetros. Migration `20261210204845_troca_vale_parametros.sql` **aplicada no `loja-dev`** em 2026-12-10. Teste `supabase/testes/etapa_2f_troca_vale.sql`: 24/24 ok (2a 32, 2b 36, 2c 31, 2d 27, 2e 35 — todos ok).
- [x] Etapa 3a — app: login, criar login, escolha de loja, menu inicial por perfil. Testado: login errado mostra mensagem em português (ligação com o Supabase ok). Testes do banco agora rodam **com dados reais** no banco (conferido simulando uma loja real: 185/185).
- [x] Etapa 3b — acesso por computador-caixa + código de vendedor; PIN para abrir/fechar caixa. Migration `20261210220815_terminal_codigo_vendedor.sql` **aplicada no `loja-dev`** em 2026-12-11. Teste `supabase/testes/etapa_3b_terminal_vendedor.sql`: 36/36 ok (2a 32, 2b 36, 2c 31, 2d 27, 2e 35, 2f 24 — todos ok, com a loja real Shop Be no banco).
- [x] Etapa 3c — telas de acesso e caixa (sem migration). Gerente: Meu PIN, Equipe (cadastrar vendedor, gerar código), Caixas (criar caixa, "usar este computador", desligar computador). Caixa: teclado de código/senha (1º acesso cria senha), abrir/fechar com PIN, trocar vendedor, "Área do gerente" sem desligar o caixa. Login anônimo ligado no `loja-dev`. Testado pelo Samuel na Shop Be: tudo funcionou.
- [x] Etapa 3d — acesso simplificado (feedback: estava burocrático). Sem senha de vendedor (só código + pop-up com o nome), caixa do dia (abrir sem PIN, fechar com PIN), gerente logado autoriza sem PIN. Migration `20261211140730_acesso_simplificado.sql` **aplicada no `loja-dev`** em 2026-12-11. Teste `etapa_3b_terminal_vendedor.sql` reescrito: 32/32 ok (2a 32, 2b 36, 2c 31, 2d 27, 2e 35, 2f 24 — todos ok).
- [x] Ajuste da 3d — gerente volta à área dele no PC do caixa **só com o PIN** (login fica guardado; `conferir_meu_pin`). Migration `20261211141826_gerente_volta_com_pin.sql` **aplicada no `loja-dev`** em 2026-12-11. Teste 3b: 36/36 ok (demais todos ok).
- [x] Etapa 3e — PDV visual (sem migration). Nova venda (código da vendedora + pop-up), bipar/digitar código (SKU, EAN ou fábrica), itens com desconto e cancelamento, desconto no total, canal (Loja/Instagram/WhatsApp), vendas em espera, pagamento por botões (dinheiro com troco, Pix, débito, crédito/link com parcelas, misturar formas), finalizar com tela de troco, consulta de estoque com preço e grade cor × tamanho. PIN só quando o banco pede (hints). Testado pelo Samuel na Shop Be: tudo ok.
- Dados de demonstração gravados na Shop Be por `supabase/dados/demo_shopbe.sql` (4 produtos, 14 SKUs, 3 peças cada) em 2026-12-11.
- [x] Etapa 3f — cadastro de produtos pelo gerente (sem migration). Produtos e preços: lista com preço/custo, novo produto (categoria → descrição → cores → tamanhos da grade → preço/custo), detalhe (preço com margem, grade cor × tamanho com saldo/código/EAN, ativar/desativar SKU, novas combinações, descrição, tirar de linha), categorias com grade, cores. Entrada de mercadoria: rascunho → grade de quantidades por produto → finalizar; cancelar = estorno. Testado pelo Samuel: tudo ok.
- Fora por enquanto: fornecedor, coleção, código de barras de fábrica e impressão de etiquetas.
- [x] Etapa 3g — troca no caixa (sem migration). Código de quem troca → nº da venda → peças (qtd, estoque/avaria, valor efetivamente pago) → cliente (telefone acha cadastro; senão nome) → motivo → PIN; fora do prazo pede liberação. Comprovante do crédito com Imprimir e **Enviar no WhatsApp** (link `wa.me` com mensagem pronta; abre o WhatsApp do PC da loja, sem API). Pagamento com **Crédito de troca** por código ou telefone. Testado pelo Samuel: troca ok (WhatsApp entrou depois do teste).
- [x] Etapa 3h — histórico de vendas no caixa (sem migration): filtro por dia e vendedora, busca por nº, nome/telefone da cliente ou código da peça; detalhe em formato de cupom (itens, descontos, pagamentos, trocas, cancelamento); imprimir, enviar no WhatsApp e "Fazer troca desta venda". Testado pelo Samuel: ok (WhatsApp da troca também ok).
- [x] Etapa 3i — códigos com a cara da loja. Migrations `20261211150810_codigo_venda.sql` e `20261211151755_codigos_numericos.sql` **aplicadas no `loja-dev`** em 2026-12-11: sigla da loja (Shop Be = SBE), código da venda `SBE-482913` em todas as telas/comprovantes, categoria e cor com código numérico, referência `010012` e peça `010012-01-M` (produtos existentes recodificados; EAN igual). Testes ajustados; novo `etapa_3i_codigo_venda.sql`: 14/14 (todos ok, 235 no total). Testado pelo Samuel: ok.
- [x] Etapa 3j — etiquetas (sem migration). Entrada finalizada → "Imprimir etiquetas": folha **A4 com 55 etiquetas de 40 × 25 mm** (5 × 11, linha tracejada para recortar), uma por peça recebida (quantidade ajustável, pular posições de folha já usada). Etiqueta: loja, preço vigente, descrição, cor · tamanho, código da peça e **EAN-13 desenhado no app** (`lib/ean13.tsx`, sem biblioteca). Imprimir com A4, escala 100%, margens nenhuma. Formato num lugar só (`FORMATO` em `componentes/Etiquetas.tsx`) para trocar por impressora térmica depois. Testado pelo Samuel: impressão e bipe ok.
- [x] Etapa 4a — painel do gerente (banco). Migration `20261211170601_painel_gerente.sql` **aplicada no `loja-dev`** em 2026-12-11: `painel_gerente(empresa, inicio, fim)` (só gerente; resumo com lucro/margem e período anterior, por dia, mais vendidos, por categoria/vendedora/canal/pagamento, trocas, cancelamentos, pendências de agora) e parâmetro `empresa.estoque_baixo_qtd` (padrão 1). Venda conta no dia em que foi finalizada (São Paulo); desconto do cupom rateado; dinheiro sem troco. Teste `etapa_4a_painel.sql`: 17/17 (252 no total).
- [x] Etapa 5a — visual novo e Gestão (sem migration). Login Selling; gerente entra na **Gestão**: menu lateral (Painel, Produtos e preços, Entrada de mercadoria, Equipe, Caixas e aparelhos, Meu PIN) e **painel interativo** (Hoje/7 dias/Mês/Ano/Datas; 6 indicadores com variação vs período anterior; gráfico por dia ou por mês com linha do período anterior e rótulos de valor; roscas por canal e pagamento; categorias; top 10; vendedoras; pendências e estoque baixo ajustável). Testado pelo Samuel: aprovado ("ficou linda a coloração").

- [x] Etapa 5a+ — todas as telas da Gestão no visual novo (Equipe com desconto/desativar/reativar, Caixas, Meu PIN, Produtos, detalhe com grade, Categorias/Cores, Entradas, Etiquetas; confirmações em janela, sem `confirm()`/`prompt()`). Telas em `app/src/paginas/gestao/` (peças comuns em `comum.tsx`); `paginas/gerente/` foi removida. **Erros do banco nunca aparecem crus:** `mensagemErro` traduz regras pelo nome (`REGRAS` em `lib/supabase.ts`) e códigos Postgres (23505, 23503, 23514, 23502, 42501). Migration `20261211181357_troca_pin_e_proprio_acesso.sql` **aplicada no `loja-dev`** em 2026-12-11. Teste `etapa_5a_pin_acesso.sql`: 15/15 (267 no total). Testado pelo Samuel: ok.
- [x] Etapa 5b — admin master, login da loja, aparelhos liberados, Gestão com PIN de 6 (tranca em 10 min), caixa ligado a aparelho, registro de acessos e trava de 10 erros, troca da senha da loja derruba todos, gerente sem e-mail. Migration `20261211183051_login_loja_aparelhos.sql` **aplicada no `loja-dev`** em 2026-12-11. Teste novo `etapa_5b_login_loja.sql`: 34/34; `etapa_3b` reescrito para o login da loja; PINs dos testes com 6 dígitos (301 no total). Shop Be: login `shopbe`, Samuel admin, gerente e vendedora de teste. Testado pelo Samuel: ok. **Próximo: documento do fluxo de acesso** (pedido do Samuel) e 5d+5e.
- [x] Etapas 5d + 5e — venda única por caixa e caixa inteiro no visual novo (tela inicial com blocos, venda com bipe grande e resumo, pagamento com botões por forma/troco rápido/parcelas, troca, histórico, comprovante, estoque; PIN, código, motivo e desconto em janelas; peças em `paginas/caixa/ui.tsx`). O caixa não usa mais `.legado`. Migration `20261211193302_venda_unica.sql` **aplicada no `loja-dev`** em 2026-12-11. Testes 2e (36/36, item novo da venda única) e 3i ajustados (302 no total). Testado pelo Samuel: ok.

- [x] Etapa 6a — publicação e nome **Bip** (sem migration). App no ar em **https://bip.samuelpedroalves99.workers.dev** (Cloudflare Worker `bip`, publica a cada push na `main`; `app/wrangler.jsonc`). Supabase: Site URL = esse endereço, `http://localhost:5173` nas Redirect URLs. Testado pelo Samuel no celular: ok.

- [x] Etapa 6b — consulta de estoque no caixa (sem migration): abre listando os produtos com peças na loja, filtra enquanto digita (nome, referência, categoria, cor; código/EAN bipado mostra a peça destacada), botões de categoria com contagem, "Só com peças" (ligado por padrão), atualizar saldos. Testado pelo Samuel: ok (pediu ajuste no celular → 6c).
- [ ] Etapa 6c — **venda pelo celular**. Migration `20261212215949_varios_aparelhos_por_caixa.sql` **aplicada no `loja-dev`** em 2026-12-12 (vários aparelhos no mesmo caixa, venda única por aparelho). Teste `etapa_6c_varios_aparelhos.sql`: 14/14 (316 no total). App: **câmera lê o código de barras** (`componentes/LeitorCamera.tsx`: leitor nativo do Android ou ZXing em WebAssembly servido pelo app, para iPhone; lanterna; na venda fica aberta para bipar várias peças), **som de bip** certo/errado + vibração (`lib/bip.ts`, mesmo som no leitor USB), venda/estoque/pagamento ajustados para tela de celular (total e Pagar fixos embaixo), Gestão › Caixas lista vários aparelhos por caixa. Câmera só funciona em https (app publicado). Aguardando teste do Samuel no celular.
- Reset da Shop Be para a apresentação (2026-12-12): vendas, caixas, trocas, vales e autorizações apagados; Beatriz = gerente, Aila e Carleane = vendedoras. Demonstração parte 2 gravada por `supabase/dados/demo_shopbe_2.sql` (categorias Colar, Brinco, Pulseira, Chapéu, Canga; cores Azul, Verde, Rosa, Dourado, Prateado; 20 produtos, 52 SKUs, 295 peças).
- [ ] Etapa 6d — **fotos dos produtos (uma por cor)**. Migration `20261212221629_fotos_produto.sql` **aplicada no `loja-dev`** em 2026-12-12: bucket público `produtos` (caminho `<empresa>/<produto>/<cor>-….webp`, só gerente grava), tabela `produto_foto` (trocar = desativar a anterior), `definir_foto_produto`/`remover_foto_produto`. Teste `etapa_6d_fotos_produto.sql`: 12/12 (328 no total). App: Gestão › produto › "Fotos por cor" (câmera/galeria, reduz no aparelho, `lib/fotos.ts`); Consultar estoque com **um cartão por produto × cor** (foto, tamanhos embaixo, **EAN com copiar** para vender peça sem etiqueta). Aguardando teste do Samuel.
- [ ] Etapa 6e — **vendas em aberto e voltar do celular**. Migration `20261214081845_vendas_em_aberto.sql` **aplicada no `loja-dev`** em 2026-12-14 (descartou a venda vazia SBE-226528). Teste `etapa_6e_vendas_em_aberto.sql`: 11/11. Aguardando teste do Samuel.
- [ ] Etapa 6f — **acesso sem liberação de aparelho** (feedback do Samuel: celular pedia liberação de novo e duplicava "Celular Samuel"). Migration `20261214084130_acesso_sem_liberacao.sql` **aplicada no `loja-dev`** em 2026-12-14: aparelho registrado sozinho, sem ambiente não lê nada, caixa único automático/escolher caixa, horário do caixa, trocar código, desconectar derruba o login. Testes 3b e 5b reescritos; novo `etapa_6f_acesso_sem_liberacao.sql`: 16/16 (355 no total). App: tela "Liberar aparelho" removida. Aguardando teste do Samuel (desconectar os "Celular Samuel" repetidos).
- [ ] Próxima (6g, decidido em 2026-12-11) — pagamentos: **foto do comprovante da maquininha obrigatória** em débito/crédito/link (não finaliza sem foto; aparelho com câmera); **Pix com QR na tela** gerado pela chave Pix da loja (cadastrada pelo gerente), valor da venda preenchido, confirmação manual "Recebi" (sem integração com banco; gateway fica para depois).

### Redesenho em andamento (decidido em 2026-12-11)
- [x] **5b feita** (ver Status).
- ~~5b Admin master + login da loja e segurança:~~ o e-mail do Samuel vira **admin master** (entra em todas as lojas e vê parâmetros); a Shop Be ganha **outro gerente** (login da loja + PIN) e uma **vendedora de teste**, para validar cada nível da hierarquia. login da loja (ex.: `shopbe` + senha) → escolher **Gestão** (PIN de 6 dígitos) ou **Caixa** (código da vendedora). Só funciona em **aparelho liberado** pelo gerente com PIN; lista de aparelhos com desligar; registro de acessos e alerta de tentativas; trava contra chute de código; Gestão tranca após 10 min parada; trocar a senha da loja desconecta todos. Login pessoal por e-mail do gerente continua (acesso de casa).
- **5c Vendedora cadastra** produto, cores/tamanhos e entrada (sem ver custo); **preço e custo só gerente** (sem preço = pendência).
- ~~5d Venda única~~ e ~~5e Caixa no visual novo~~: **feitas** (ver Status).
- Depois: cliente na venda, etiquetas a partir do produto, ambiente admin, tema por loja. Ajuste pequeno: mensagens de erro do banco na troca ainda citam o nº interno da venda.
- [ ] Depois: painel do gerente (dashboard), ambiente admin (Samuel), tema por loja e endereço próprio (ex.: `selling.com.br/shopbe`).

### Visão do produto
- Nome do produto: **Bip** — slogan **"Seu negócio num bip."** (decidido em 2026-12-11; antes "Selling"). O domínio técnico do login da loja continua `@lojas.selling.app` (ninguém vê; trocar exigiria migrar os logins). Três ambientes: **admin** (Samuel ajusta cada negócio), **gerente** (dashboard de resultados, pendências, mais vendidos; toma o controle), **vendedor** (PDV simples e visual). Login único; ao entrar, o app assume o tema da loja.
- Princípio de tela: **o mínimo de senhas possível** no balcão; PIN só para ações de risco.

### Ambiente
- Supabase `loja-dev`: ref `nfgsofcrkaacjachqjal`, Postgres 17, região **us-east-2** (criado fora de São Paulo; região não muda depois de criado). Produção: **a decidir** (sugestão: criar em São Paulo).

### Advisor do Supabase
- Avisos de segurança "SECURITY DEFINER executável por authenticated" são **esperados**: são as RPCs do app e validam empresa/perfil por dentro.
- "auth_allow_anonymous_sign_ins" (um por política): aviso de configuração; o app **não usa mais** login anônimo (5b). Desligar no painel some com eles.
- "auth_leaked_password_protection": opção do painel (recusar senhas vazadas) — avaliar ao ir para produção.

### Testes
- Ficam em `supabase/testes/`, um por etapa. Rodam no remoto dentro de um bloco que termina com erro proposital (rollback) e só mostram o resumo + falhas. Sequences não voltam com rollback: o teste guarda `empresa_codigo_seq` no início e devolve o mesmo valor no fim. Podem rodar com lojas reais no banco (só enxergam o que criam).

## Fora do MVP

Site, integração com maquininha, nota fiscal, offline, relatórios avançados.

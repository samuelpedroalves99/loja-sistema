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
- **App:** React + Vite + TypeScript (um app só para PDV e retaguarda; PWA depois).
- **Auth:** Supabase Auth (e-mail/senha).
- **Hospedagem (pós-MVP):** Cloudflare Pages ligado ao GitHub, prévia a cada push.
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

- **Referência:** sigla da categoria (3 letras) + sequência de 4 dígitos por empresa e categoria. Ex.: `BIQ0012`.
- **SKU:** `referencia-siglacor-tamanho`. Ex.: `BIQ0012-PRE-M`. Um SKU por produto × cor × tamanho.
- **EAN-13 interno:** `2` + código da empresa (3 dígitos) + sequência (8 dígitos) + dígito verificador GS1. Gerado no banco a partir de sequence.
- EAN de fábrica adicional vai em `sku_codigo_barras`.

## Modelo de dados (MVP)

Todas com `id`, `empresa_id`, auditoria.

- `empresa`, `local` (loja/depósito/site), `usuario_empresa` (user_id, empresa_id, perfil gerente/vendedor, desconto_max_pct, pin_hash, ativo)
- `categoria` (nome, sigla), `cor` (nome, sigla), `fornecedor`
- `produto` (referencia, descricao, categoria_id, fornecedor_id, colecao, ativo)
- `sku` (produto_id, cor_id, tamanho, codigo_sku, ean, ativo), `sku_codigo_barras`
- `preco` (produto_id, preco_venda, custo, inicio, fim) — sem preço por SKU
- `movimento_estoque` (sku_id, local_id, tipo, quantidade ±, custo_unit, documento_tipo, documento_id)
- `entrada`, `balanco`
- `caixa_sessao`, `caixa_movimento`
- `venda` (numero por empresa, sessao_id, canal, status, subtotal, desconto, total, cliente), `venda_item`, `venda_pagamento`
- `autorizacao` (quem pediu, gerente que autorizou, quando, ação, documento, motivo)

## Regras de negócio

### Preço
- O preço é do **produto** e vale para todas as cores e tamanhos. Não existe preço por SKU.
- Produto pode ser cadastrado sem preço, mas **não pode ser vendido sem preço** (o PDV e o banco bloqueiam).

### Perfis (só dois; não existe "dono")
- **Vendedor:** abre caixa, vende, aplica desconto até o próprio limite, consulta estoque.
- **Gerente:** tudo do vendedor + cadastro de produto, preço, entrada, balanço, usuários, relatórios.

### Autorização do gerente (PIN)
- Cada gerente tem um PIN numérico de autorização, guardado **só como hash** (pgcrypto/bcrypt), nunca em texto.
- Exigem PIN de gerente na hora, mesmo com vendedor logado: **sangria, devolução, troca, cancelamento de item do cupom, cancelamento de cupom inteiro, desconto acima do limite do vendedor, venda sem saldo, reabertura de caixa.**
- Toda autorização grava: quem pediu, qual gerente autorizou, quando, o quê (ação + documento) e o **motivo (texto obrigatório)**.
- Fluxo: o operador escolhe o **nome do gerente** numa lista e o gerente digita o PIN (PIN não precisa ser único).
- **5 erros seguidos** bloqueiam o PIN daquele gerente por **15 minutos**.

### Códigos da empresa e grades
- Cada empresa recebe um **código sequencial de 3 dígitos** (001, 002…) na criação, usado no EAN interno.
- **Grade de tamanhos por categoria**, configurável (tabela). Padrão inicial: PP, P, M, G, GG, U (único). Numeração (34, 36…) pode vir depois.

### Troca e vale-troca
- Devolução/troca gera **vale-troca** com saldo e validade; o cliente usa na hora ou depois, em uma ou mais compras (forma de pagamento `credito_loja`).
- **Prazo de troca** configurável por empresa, padrão **30 dias**, impresso no cupom.

### Caixa e canais
- **Toda venda exige caixa aberto**, qualquer canal (loja, Instagram, WhatsApp). O canal só diferencia nos relatórios.

### Desconto
- No item ou no total do cupom, em R$ ou em %.
- O limite do vendedor (`desconto_max_pct`) vale sobre o **desconto total da venda ÷ subtotal**. Acima disso, só com PIN.

### Travas contra erro do operador (todas validadas nas funções do banco)
- Não vende sem caixa aberto, sem preço ou sem saldo (sem saldo só com PIN).
- Desconto nunca deixa item ou total negativo e nunca passa de 100%.
- Pagamentos fecham **exatamente** o total; troco só em dinheiro.
- Parcelas só no crédito, com limite configurável por empresa (padrão 12x).
- Quantidade acima de 10 no mesmo item pede confirmação.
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
npx supabase db push --dry-run             # mostra o que seria aplicado (não altera nada)
npx supabase db push                       # APLICA no remoto — pedir confirmação antes
npx supabase gen types typescript --linked > app/src/lib/database.types.ts

# App (preencher quando o app existir)
# npm install / npm run dev / npm run build
```

## Fora do MVP

Site, integração com maquininha, nota fiscal, offline, relatórios avançados.

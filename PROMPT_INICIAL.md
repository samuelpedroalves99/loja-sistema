# Contexto do projeto

Vamos construir do zero um sistema de gestão para pequenas lojas de varejo de moda. A primeira cliente é a loja de moda praia da minha cunhada (biquíni, maiô, saída de praia, bolsas, acessórios). Hoje ela faz tudo à mão, vende no balcão, pelo Instagram e pelo WhatsApp. O sistema precisa ser simples de operar por funcionários sem conhecimento técnico, e ao mesmo tempo bem fundamentado para durar e atender outras lojas no futuro (modelo SaaS).

Sobre mim: sou analista de BI e engenheiro de dados. Domino SQL (T-SQL no SQL Server), Power BI e Python. **Não tenho experiência** com Node, React, Supabase, Git na linha de comando nem deploy de aplicações web. Explique cada comando antes de rodar, em português, de forma curta, e me diga o que eu preciso fazer fora do terminal (criar conta, copiar chave, clicar em algo).

Responda sempre em português do Brasil, de forma direta.

# Stack decidida

- **Banco:** Postgres no Supabase (projeto na nuvem, região São Paulo). Sem Docker por enquanto: use o Supabase CLI via `npx supabase` ligado ao projeto remoto de desenvolvimento.
- **Migrations:** em `supabase/migrations`, versionadas no Git. Toda mudança de banco é migration, nunca alteração manual pelo painel.
- **App:** React + Vite + TypeScript, instalável como PWA depois. Um app só para PDV e retaguarda.
- **Hospedagem (depois do MVP rodando local):** Cloudflare Pages ligado ao GitHub, com deploy de prévia a cada push.
- **Código:** este repositório no GitHub.

# Princípios (não negociáveis)

1. **Multi-empresa desde o dia 1.** Toda tabela de negócio tem `empresa_id`. Isolamento por RLS no Postgres, usando o usuário logado (Supabase Auth) e uma tabela de vínculo usuário × empresa com perfil.
2. **Estoque é livro de movimentos por local.** Tabela `movimento_estoque` (entrada, venda, devolução, ajuste, estorno, transferência). Saldo é sempre derivado (view). Nunca existe "saldo digitado".
3. **Nada se apaga.** Cancelamento = estorno. Produto fora de linha = inativo. Toda tabela tem `criado_em`, `criado_por`; as editáveis têm `atualizado_em`, `atualizado_por`.
4. **Regra crítica mora no banco.** Finalizar venda, cancelar, abrir/fechar caixa, gerar códigos e registrar entrada são funções SQL (`plpgsql`, chamadas via RPC), transacionais. O front só chama.
5. **Preço com vigência.** A venda grava preço e custo praticados.
6. **Transacional separado do analítico.** Relatórios leem views.
7. **Integrações idempotentes** (para o futuro: pedidos do site, extratos).

# Modelo de dados (base para o MVP)

Todas com `id uuid`, `empresa_id`, auditoria.

- `empresa` (nome, documento, ativa) · `local` (nome, tipo: loja/depósito/site) · `usuario_empresa` (user_id do auth, empresa_id, perfil: dono/gerente/vendedor, desconto_max_pct, ativo)
- `categoria` (nome, sigla de 3 letras) · `cor` (nome, sigla de 3 letras) · `fornecedor`
- `produto` (referencia, descricao, categoria_id, fornecedor_id, colecao, ativo)
- `sku` (produto_id, cor_id, tamanho, codigo_sku, ean, ativo) — um por produto × cor × tamanho
- `sku_codigo_barras` (sku_id, codigo) — para EAN de fábrica além do nosso
- `preco` (produto_id, sku_id opcional, preco_venda, custo, inicio, fim)
- `movimento_estoque` (sku_id, local_id, tipo, quantidade +/−, custo_unit, documento_tipo, documento_id)
- `entrada` (fornecedor_id, data, nota_fornecedor, obs) · `balanco` (local_id, data, status)
- `caixa_sessao` (local_id, usuario, abertura_em, troco_inicial, fechamento_em, status) · `caixa_movimento` (sangria, suprimento, informado no fechamento por forma)
- `venda` (numero sequencial por empresa, sessao_id, canal: loja/instagram/whatsapp/site, status, subtotal, desconto, total, cliente_nome, cliente_telefone)
- `venda_item` (venda_id, sku_id, quantidade, preco_unit, desconto, custo_unit)
- `venda_pagamento` (venda_id, forma: pix/dinheiro/débito/crédito/crédito_loja, valor, parcelas)

# Regras de código

- **Referência:** sigla da categoria + sequência de 4 dígitos por empresa e categoria. Ex.: `BIQ0012`.
- **SKU:** `referencia-siglacor-tamanho`. Ex.: `BIQ0012-PRE-M`.
- **EAN-13 interno:** `2` + código da empresa (3 dígitos) + sequência (8 dígitos) + dígito verificador GS1. Prefixo 2 = uso interno de loja. Gerado por função no banco a partir de uma sequence.

# Escopo do MVP (nesta ordem)

1. **Banco:** migrations do modelo acima, RLS, funções de geração de códigos, view de saldo por SKU e local, e testes SQL das funções (pode ser script de verificação simples).
2. **Login e empresa:** login por e-mail/senha (Supabase Auth); dono cria a loja.
3. **Cadastro de produto** com grade (cores × tamanhos) gerando SKUs e EANs.
4. **Entrada de mercadoria** por grade ou bipando, gerando movimentos e fila de etiquetas.
5. **Etiquetas:** página de impressão pelo navegador com código de barras EAN-13 (tag 35 × 50 mm).
6. **PDV:** abrir caixa (troco) → bipar (leitor USB funciona como teclado + Enter; campo de busca sempre com foco) → mostra produto, cor, tamanho, preço e saldo → confirma no cupom → quantidade e desconto (limite do perfil) → um ou mais pagamentos, com parcelas no crédito → finalizar via função SQL → cupom não fiscal 80 mm impresso pelo navegador, com prazo de troca, código de barras da venda e "NÃO É DOCUMENTO FISCAL".
7. **Cancelamento de venda** (estorno; só gerente/dono) e **troca** simples (devolução gera crédito usado na nova venda).
8. **Fechamento de caixa às cegas:** operador informa o contado por forma sem ver o esperado; depois o sistema mostra a diferença.
9. **Balanço:** contagem por bipagem, ajuste só do que foi contado.
10. **Telas simples:** botões grandes, uma ação por tela, pensado para funcionário sem prática.

Fora do MVP: site, integração com maquininha, nota fiscal, offline, relatórios avançados.

# Como quero trabalhar

1. **Primeiro**, crie um `CLAUDE.md` na raiz com este contexto resumido (stack, princípios, convenções, comandos), para as próximas sessões.
2. **Depois**, me apresente um plano em etapas pequenas e espere meu ok antes de começar.
3. Me guie no setup do que faltar: Supabase (criar projeto, pegar URL e chave anon, `npx supabase login` e `link`), variáveis em `.env.local` (nunca commitar; `.env.example` sim).
4. Uma etapa por vez: implemente, rode, valide, me mostre como testar e faça commit com mensagem clara em português.
5. **Antes de qualquer comando que altere o banco remoto** (`db push`, reset), me diga o que vai mudar e peça confirmação.
6. Prefira SQL legível e comentado; nomes de tabelas e colunas em português, snake_case.
7. Quando houver decisão de negócio em aberto, pergunte em vez de inventar.

Comece pelo passo 1 (CLAUDE.md) e pelo plano.

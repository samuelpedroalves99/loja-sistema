# Trabalhar no Bip em outro computador

Só para **testar ou usar** o Bip não precisa instalar nada: abra https://bip.samuelpedroalves99.workers.dev
(no celular, a 1ª vez pede para um gerente liberar o aparelho com o PIN).

Para **desenvolver** (mexer no código com o Claude), faça a preparação abaixo uma única vez por computador.

## 1. Instalar os programas (uma vez)

| Programa | Onde baixar | Observação |
| --- | --- | --- |
| Git | https://git-scm.com/download/win | Next em tudo |
| Node.js (versão LTS) | https://nodejs.org | Next em tudo |
| Claude (app desktop) | https://claude.ai/download | Entrar com a mesma conta e usar a aba **Code** |

Depois de instalar, feche e abra o PowerShell de novo.

## 2. Baixar o projeto (uma vez)

No PowerShell:

```powershell
git config --global user.name "Samuel"
```

```powershell
git config --global user.email "seu-email-do-github"
```

```powershell
cd ~; mkdir projetos; cd projetos; git clone https://github.com/samuelpedroalves99/loja-sistema.git
```

Na primeira vez que o Git falar com o GitHub, abre uma janela para entrar na conta do GitHub.

## 3. Criar o arquivo de configuração do app (uma vez)

O arquivo `app/.env.local` **não vai para o GitHub** (de propósito). Crie de novo:

1. Copie `app/.env.example` para `app/.env.local`.
2. No painel do Supabase (projeto `loja-dev`) → **Project Settings → API Keys**: cole a **URL** do projeto e a chave **publishable** (a pública).
   Nunca a `service_role`/secret.

## 4. Instalar as dependências e ligar o Supabase (uma vez)

```powershell
cd ~/projetos/loja-sistema/app; npm install
```

```powershell
cd ~/projetos/loja-sistema; npx supabase login
```

```powershell
npx supabase link --project-ref nfgsofcrkaacjachqjal
```

O `link` pede a senha do banco: ela está no painel do Supabase (Project Settings → Database). Digite só no terminal, nunca no chat.

## 5. Abrir no Claude

No app Claude → aba **Code** → escolha a pasta `projetos/loja-sistema`. O `CLAUDE.md` traz todo o contexto do projeto.

## Toda vez que trocar de computador

1. **Antes de sair** do PC onde estava: garantir que tudo foi commitado e enviado (peça ao Claude: "commita e envia").
2. **Ao começar** no outro PC: peça ao Claude "atualiza o projeto" (ele roda `git pull` na branch certa).
3. Para ver o app no PC: `npm run dev` dentro de `app/` e abrir http://localhost:5173.

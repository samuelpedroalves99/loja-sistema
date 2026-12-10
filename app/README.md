# App da loja (PDV + retaguarda)

React + Vite + TypeScript. Fala com o banco só pelo Supabase (RPCs e views).

1. Copie `.env.example` para `.env.local` e preencha a URL e a chave **publishable** do Supabase.
2. `npm install`
3. `npm run dev` → http://localhost:5173

Depois de cada migration, regerar os tipos (na raiz do projeto):
`npx supabase gen types typescript --remote > app/src/lib/database.types.ts`

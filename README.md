# Doceria

Painel administrativo e catálogo público para venda de doces.

## Configuração

Defina no `.env`:

- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_D1_DATABASE_ID`
- `CLOUDFLARE_API_TOKEN`
- `UPSTASH_REDIS_REST_URL`
- `UPSTASH_REDIS_REST_TOKEN`
- `JWT_SECRET`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (obrigatória para uploads pelo servidor)
- `SITE_NAME` (opcional, usado como nome inicial)
- `WHATSAPP_NUMBER` (opcional, DDD e número, somente dígitos; valor inicial; o código 55 é adicionado para números brasileiros)

As configurações editáveis ficam na tabela `configs` do D1 e são cacheadas no Upstash Redis. O `JWT_SECRET` deve ser uma chave aleatória forte e é obrigatório em produção.

## Executar

```bash
npm install
npm start
```

Acesse `http://localhost:3000` para o catálogo e `http://localhost:3000/admin` para criar o primeiro administrador.

## Deploy na Vercel

1. Importe este repositório na Vercel e mantenha o diretório raiz do projeto.
2. Em **Settings → Environment Variables**, configure `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID`, `CLOUDFLARE_API_TOKEN`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `JWT_SECRET`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY`. `SITE_NAME` e `WHATSAPP_NUMBER` são opcionais.
3. Use o preset **Other** sem comando de build. A configuração em `vercel.json` encaminha `/admin` para a página do painel e `/api/*` para uma Vercel Function.
4. Faça o deploy e acesse `/` para a loja ou `/admin` para entrar no painel.

Use um `JWT_SECRET` aleatório e forte, diferente do segredo de desenvolvimento. A Function executa as migrações D1 na primeira solicitação de cada instância.
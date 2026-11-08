---
paths:
  - "frontend/worker/**"
  - "docker-compose.yml"
  - "frontend/Dockerfile"
  - "backend/Dockerfile"
  - "railway.toml"
  - "backend/railway.toml"
  - "frontend/.env.example"
  - "backend/.env.example"
  - "frontend/vite.config.ts"
  - ".github/**"
---

# Borda, build e deploy

Detalhes: `docs/agent-index/deployment.md`.

- **ARQ-07** origem nova de terceiro (mídia, frame, script, API externa) entra na CSP de `frontend/worker/index.ts` (`contentSecurityPolicy`) **e** no teste de CSP em `tests/rendered-html.test.mjs`. O `wss:` do próprio backend já é montado da `API_URL` de runtime: não o escreva à mão.
- **SEC-03** variável nova em `frontend/.env.example` ou `backend/.env.example` e no `README.md`.
- Conexão é configuração de **runtime** (ADR 0002): `API_URL`/`MEDIA_CDN_URL` no serviço frontend (sugestão: `https://${{backend.RAILWAY_PUBLIC_DOMAIN}}`), `ICE_STUN_URLS` no backend. Mudou, reinicia; não precisa rebuild. `NEXT_PUBLIC_API_URL` só vale como fallback de transição — não crie variável `NEXT_PUBLIC_*` nova.
- Cookie cross-domain no Railway exige HTTPS nos dois lados e `FRONTEND_URL` igual à origem do navegador.
- Commit de arquivo novo em `.github/workflows/` é bloqueado pelo classificador de permissões deste ambiente: deixe o arquivo no disco e peça ao dono para versionar.

# Super TV v3 — Cloudflare Worker (HTTPS API & Stream Proxy)

Este Worker corre en la red global gratuita de Cloudflare (100.000 requests/día gratis) y permite que **Super TV v3 Web (GitHub Pages)** cargue StarLatino, TMDB, portadas y streams HLS/MP4 sobre HTTPS con CORS habilitado, **sin exponer nunca tus claves en GitHub ni en el navegador**.

## Despliegue en 2 minutos

```bash
cd cloudflare-worker
npx wrangler login
npx wrangler deploy
```

Luego cargá tus secretos en Cloudflare (quedan cifrados en Cloudflare, nunca en Git):

```bash
npx wrangler secret put STARLATINO_BASE
npx wrangler secret put STARLATINO_USER
npx wrangler secret put STARLATINO_PASS
npx wrangler secret put TMDB_API_KEY
npx wrangler secret put LAMOVIE_BASE
npx wrangler secret put ANDROIDLATINO_URL
```

Al terminar `wrangler deploy`, Cloudflare te da tu URL (por ejemplo `https://supertv-v3-worker.<tu-usuario>.workers.dev`).
Pegala como Secret `SUPERTV_WORKER_URL` en GitHub (`Settings -> Secrets and variables -> Actions`) y GitHub Pages la conecta automáticamente.

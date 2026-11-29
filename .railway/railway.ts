/**
 * Infraestrutura da Coxia no Railway (Infrastructure as Code).
 * Referência: https://docs.railway.com/infrastructure-as-code/reference
 *
 * Fluxo: `railway config plan` → revisar o diff → `railway config apply`.
 * Ambientes: "staging" e "production" (mesmo arquivo, parâmetros por ambiente via ctx).
 *
 * Segredos NUNCA ficam aqui: `preserve()` mantém o valor já definido no Railway e
 * `ctx.shared.X` referencia variáveis compartilhadas do ambiente (criar antes do primeiro apply):
 *   AI_SERVICE_TOKEN, ZAPI_INSTANCE_ID, ZAPI_INSTANCE_TOKEN, ZAPI_CLIENT_TOKEN, ZAPI_WEBHOOK_SECRET
 *
 * Builds: todos os serviços usam o Dockerfile do próprio app com contexto na raiz do monorepo
 * (RAILWAY_DOCKERFILE_PATH). O estágio final de cada Dockerfile é o de produção.
 *
 * A CONFIRMAR no primeiro `railway config plan`:
 *  - nomes das variáveis expostas pelo bucket (ENDPOINT, BUCKET, ACCESS_KEY_ID, SECRET_ACCESS_KEY, REGION);
 *  - região do bucket (não pode ser alterada depois de criado);
 *  - geração dos domínios públicos de `api`, `web` e `site` (domínio customizado ou gerado pelo Railway).
 *  - `site` recebe casakaju.com (e www.casakaju.com, que o nginx redireciona para casakaju.com).
 *  - `resident` recebe residente.casakaju.com (workspace do residente).
 *
 * E-mail (Resend): EMAIL_PROVIDER e RESEND_API_KEY ficam com preserve() no worker. Sem eles o worker
 * sobe com o provedor "fake" (só registra). Depois de verificar casakaju.com no Resend, defina
 * RESEND_API_KEY e EMAIL_PROVIDER=resend no serviço worker.
 */
import { bucket, defineRailway, github, group, postgres, preserve, project, redis, ref, service } from 'railway/iac';

const REPO = 'pablovicz/coxia';
// Regiões de bucket: sjc, iad, ams, sin. Nenhuma no Brasil; iad (Virgínia) é a de menor latência.
const BUCKET_REGION = 'iad';

export default defineRailway((ctx) => {
  const prod = ctx.environment === 'production';
  const branch = 'main';
  const source = () => github(REPO, { branch });

  const db = postgres('postgres');
  const cache = redis('redis');
  const media = bucket('media', { region: BUCKET_REGION });

  const storageEnv = {
    S3_ENDPOINT: ref(media, 'ENDPOINT'),
    S3_BUCKET: ref(media, 'BUCKET'),
    S3_ACCESS_KEY_ID: ref(media, 'ACCESS_KEY_ID'),
    S3_SECRET_ACCESS_KEY: ref(media, 'SECRET_ACCESS_KEY'),
    S3_REGION: ref(media, 'REGION'),
    S3_FORCE_PATH_STYLE: 'false',
    S3_SIGNED_URL_TTL: '900',
  };

  const whatsappEnv = {
    WHATSAPP_PROVIDER: 'zapi',
    ZAPI_BASE_URL: 'https://api.z-api.io',
    ZAPI_INSTANCE_ID: ctx.shared.ZAPI_INSTANCE_ID,
    ZAPI_INSTANCE_TOKEN: ctx.shared.ZAPI_INSTANCE_TOKEN,
    ZAPI_CLIENT_TOKEN: ctx.shared.ZAPI_CLIENT_TOKEN,
    ZAPI_WEBHOOK_SECRET: ctx.shared.ZAPI_WEBHOOK_SECRET,
  };

  const commonEnv = {
    NODE_ENV: 'production',
    LOG_LEVEL: prod ? 'info' : 'debug',
    ORG_DEFAULT_TIMEZONE: 'America/Sao_Paulo',
    // Check-in dos residentes (link e QR da sala): desligado; as horas saem no horário da reserva.
    CHECK_IN_ENABLED: 'false',
    DATABASE_URL: db.env.DATABASE_URL,
    REDIS_URL: cache.env.REDIS_URL,
    // Rede privada: o serviço de IA nunca é exposto publicamente.
    AI_SERVICE_URL: 'http://${{ai.RAILWAY_PRIVATE_DOMAIN}}:${{ai.PORT}}',
    AI_SERVICE_TOKEN: ctx.shared.AI_SERVICE_TOKEN,
    AI_TIMEOUT_MS: '60000',
  };

  const ai = service('ai', {
    source: source(),
    healthcheck: '/health',
    healthcheckTimeout: 30,
    env: {
      RAILWAY_DOCKERFILE_PATH: 'apps/ai/Dockerfile',
      PORT: '8000',
      AI_SERVICE_TOKEN: ctx.shared.AI_SERVICE_TOKEN,
      AI_PROVIDER: prod ? 'openai' : 'fixture',
      OPENAI_API_KEY: preserve(),
      OPENAI_MODEL: 'gpt-4.1-mini',
      OPENAI_TRANSCRIBE_MODEL: 'gpt-4o-mini-transcribe',
      LOG_LEVEL: prod ? 'info' : 'debug',
    },
  });

  const api = service('api', {
    source: source(),
    healthcheck: '/health',
    healthcheckTimeout: 60,
    // Migrations antes de cada deploy; falha interrompe o deploy.
    preDeploy: 'pnpm --filter @coxia/database db:deploy',
    replicas: prod ? 2 : 1,
    env: {
      RAILWAY_DOCKERFILE_PATH: 'apps/api/Dockerfile',
      PORT: '3000',
      ...commonEnv,
      ...whatsappEnv,
      ...storageEnv,
      JWT_SECRET: preserve(),
      JWT_EXPIRES_IN: '15m',
      // Domínios do painel (web), do site público (site) e do workspace do residente (resident).
      CORS_ORIGINS:
        'https://coxia.casakaju.com,https://coxia.up.railway.app,https://${{web.RAILWAY_PUBLIC_DOMAIN}},https://casakaju.com,https://www.casakaju.com,https://${{site.RAILWAY_PUBLIC_DOMAIN}},https://residente.casakaju.com,https://${{resident.RAILWAY_PUBLIC_DOMAIN}}',
    },
  });

  const worker = service('worker', {
    source: source(),
    healthcheck: '/health',
    healthcheckTimeout: 60,
    // Uma réplica basta no piloto; o outbox usa SKIP LOCKED e os schedulers são idempotentes.
    replicas: 1,
    env: {
      RAILWAY_DOCKERFILE_PATH: 'apps/worker/Dockerfile',
      PORT: '3001',
      ...commonEnv,
      ...whatsappEnv,
      ...storageEnv,
      WORKER_CONCURRENCY: '5',
      MORNING_BRIEFING_TIME: '08:00',
      // Convites de acesso e de reservas dos residentes.
      EMAIL_PROVIDER: preserve(),
      RESEND_API_KEY: preserve(),
      EMAIL_FROM: 'Casa Kaju <reservas@casakaju.com>',
      EMAIL_FROM_NOTICES: 'Casa Kaju <noreply@casakaju.com>',
      EMAIL_FROM_RECOVERY: 'Casa Kaju <recovery@casakaju.com>',
      EMAIL_FROM_WELCOME: 'Casa Kaju <contato@casakaju.com>',
      RESIDENT_APP_URL: 'https://residente.casakaju.com',
      // Links dos avisos por e-mail às administradoras (lembretes, contas, compromissos, orçamentos).
      STAFF_APP_URL: 'https://coxia.casakaju.com',
    },
  });

  const web = service('web', {
    source: source(),
    healthcheck: '/health',
    env: {
      RAILWAY_DOCKERFILE_PATH: 'apps/web/Dockerfile',
      PORT: '8080',
      // Usado como build arg (ARG VITE_API_URL no Dockerfile).
      VITE_API_URL: 'https://${{api.RAILWAY_PUBLIC_DOMAIN}}',
      // Link do QR code de check-in das salas.
      VITE_RESIDENT_APP_URL: 'https://residente.casakaju.com',
      // Link do QR code de check-in dos eventos (página no site).
      VITE_SITE_URL: 'https://casakaju.com',
    },
  });

  // Workspace do residente (residente.casakaju.com): reservas, saldo de horas, check-in e pagamentos.
  const resident = service('resident', {
    source: source(),
    healthcheck: '/health',
    env: {
      RAILWAY_DOCKERFILE_PATH: 'apps/resident/Dockerfile',
      PORT: '8080',
      VITE_API_URL: 'https://${{api.RAILWAY_PUBLIC_DOMAIN}}',
    },
  });

  // Site público casakaju.com: páginas estáticas (Next.js) e o formulário de orçamento, que vai para a api.
  const site = service('site', {
    source: source(),
    healthcheck: '/health',
    env: {
      RAILWAY_DOCKERFILE_PATH: 'apps/site/Dockerfile',
      PORT: '8080',
      // Usado como build arg (ARG NEXT_PUBLIC_API_URL no Dockerfile).
      NEXT_PUBLIC_API_URL: 'https://${{api.RAILWAY_PUBLIC_DOMAIN}}',
    },
  });

  return project('coxia', {
    resources: [group('Dados', [db, cache, media]), group('Backend', [api, worker, ai]), web, resident, site],
  });
});

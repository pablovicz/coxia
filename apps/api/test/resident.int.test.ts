/**
 * Workspace do residente pela API: convite → senha → login; isolamento entre residente e equipe
 * (e entre residentes); reserva com saldo; check-in pela equipe; SSE de atualização.
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { createPrismaClient } from '@coxia/database';
import { hashAuthToken } from '@coxia/domain';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadApiEnv } from '../src/config/env';
import { createApp } from '../src/main';

const env = loadApiEnv({
  ...process.env,
  NODE_ENV: 'test',
  LOG_LEVEL: 'error',
  WHATSAPP_PROVIDER: 'fake',
  JWT_SECRET: 'test-jwt-secret-test-jwt-secret-00',
  AI_SERVICE_TOKEN: 'test-ai-token-000000',
  ZAPI_WEBHOOK_SECRET: 'test-webhook-secret-0123456789',
  S3_ENDPOINT: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
  S3_BUCKET: 'coxia-media',
  S3_ACCESS_KEY_ID: 'coxia',
  S3_SECRET_ACCESS_KEY: 'coxia-dev-secret',
});

const prisma = createPrismaClient(env.DATABASE_URL);
let app: INestApplication;
let orgId: string;
let spaceId: string;
let lumeId: string;
let xpoId: string;
let contractId: string;
let adminToken: string;
let lumeToken: string;
const run = randomUUID().slice(0, 8);
const adminEmail = `admin-${run}@coxia.test`;
const lumeEmail = `lume-${run}@residente.test`;
const xpoEmail = `xpo-${run}@residente.test`;
const http = () => request(app.getHttpServer());
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

/** Daqui a N dias, no horário local informado (America/Sao_Paulo, sem horário de verão). */
function slot(daysAhead: number, hhmm: string) {
  const date = new Date(Date.now() + daysAhead * 86400_000).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  return new Date(`${date}T${hhmm}:00-03:00`);
}

/** Dia do mês de hoje (America/Sao_Paulo). */
const todayDay = Number(new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }).slice(8, 10));

/** Lê o token do e-mail de convite enfileirado e troca por um conhecido (o banco só guarda o hash). */
async function inviteToken(email: string) {
  const delivery = await prisma.notificationDelivery.findFirstOrThrow({ where: { recipient: email, channel: 'email' }, orderBy: { createdAt: 'desc' } });
  return (delivery.payload as { token: string }).token;
}

beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: 'Casa Kaju', slug: `res-api-${run}` } })).id;
  const u = await prisma.user.create({ data: { email: adminEmail, name: 'Admin', passwordHash: await bcrypt.hash('senha-forte-123', 4) } });
  await prisma.organizationMember.create({ data: { organizationId: orgId, userId: u.id, role: 'admin' } });
  spaceId = (await prisma.space.create({ data: { organizationId: orgId, name: 'Sala Média', slug: 'sala-media' } })).id; // sem regras = sempre aberta
  app = await createApp(env);
  await app.init();
  adminToken = (await http().post('/auth/login').send({ email: adminEmail, password: 'senha-forte-123' })).body.accessToken;
});

afterAll(async () => {
  await app?.close();
  await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
  await prisma.user.deleteMany({ where: { email: adminEmail } });
  await prisma.$disconnect();
});

describe('acesso do residente', () => {
  it('admin cadastra residentes e contrato', async () => {
    const mk = async (name: string, phone: string, email: string) =>
      (await http().post('/residents').set(auth(adminToken)).send({ name, phone, email }).expect(201)).body.id as string;
    lumeId = await mk('Coletivo Lume', `4199${run.replace(/\D/g, '0').slice(0, 7).padEnd(7, '1')}`, lumeEmail);
    xpoId = await mk('Cia XPO', `4198${run.replace(/\D/g, '0').slice(0, 7).padEnd(7, '2')}`, xpoEmail);
    // Dia de pagamento = hoje: o mês aberto vai de hoje até a véspera do mesmo dia no mês que vem,
    // então "amanhã" (usado nas reservas abaixo) cai sempre nele, mesmo no fim do mês.
    const res = await http()
      .post(`/residents/${lumeId}/contracts`)
      .set(auth(adminToken))
      .send({ spaceId, monthlyMinutes: 600, monthlyAmountCents: 90000, cycleDay: todayDay, startsOn: '2026-01-01' })
      .expect(201);
    contractId = res.body.id;
    await http().post(`/residents/${xpoId}/contracts`).set(auth(adminToken)).send({ spaceId, monthlyMinutes: 120, cycleDay: todayDay, startsOn: '2026-01-01' }).expect(201);
  });

  it('convite → definir senha → login; link vale uma vez', async () => {
    const res = await http().post(`/residents/${lumeId}/access/invite`).set(auth(adminToken)).expect(200);
    expect(res.body).toMatchObject({ email: lumeEmail, status: 'invited', hasPassword: false });
    const token = await inviteToken(lumeEmail);
    await http().post('/resident-auth/password').send({ token, password: 'curta' }).expect(422);
    await http().post('/resident-auth/password').send({ token, password: 'senha-do-lume' }).expect(204);
    await http().post('/resident-auth/password').send({ token, password: 'outra-senha-1' }).expect(422);
    expect((await prisma.residentAuthToken.findUniqueOrThrow({ where: { tokenHash: hashAuthToken(token) } })).usedAt).not.toBeNull();
    await http().post('/resident-auth/login').send({ email: lumeEmail, password: 'errada-123' }).expect(401);
    const login = await http().post('/resident-auth/login').send({ email: lumeEmail.toUpperCase(), password: 'senha-do-lume' }).expect(200);
    lumeToken = login.body.accessToken;
    expect(login.body.resident).toMatchObject({ id: lumeId, name: 'Coletivo Lume' });
  });

  it('token do residente não entra em rota da equipe, e o da equipe não entra no workspace', async () => {
    await http().get('/residents').set(auth(lumeToken)).expect(403);
    await http().get('/bookings').query({ from: new Date().toISOString(), to: new Date().toISOString() }).set(auth(lumeToken)).expect(403);
    await http().get('/auth/me').set(auth(lumeToken)).expect(403);
    await http().get('/me').set(auth(adminToken)).expect(403);
    await http().post('/resident-auth/login').send({ email: adminEmail, password: 'senha-forte-123' }).expect(401);
  });

  it('GET /me traz os contratos do residente com o saldo', async () => {
    const res = await http().get('/me').set(auth(lumeToken)).expect(200);
    expect(res.body.contracts).toHaveLength(1);
    expect(res.body.contracts[0]).toMatchObject({ id: contractId, monthlyMinutes: 600, balance: { current: { availableMinutes: 600 } } });
  });

  it('esqueci a senha responde igual para qualquer e-mail', async () => {
    await http().post('/resident-auth/forgot').send({ email: 'ninguem@nada.test' }).expect(204);
    await http().post('/resident-auth/forgot').send({ email: lumeEmail }).expect(204);
    expect(await prisma.notificationDelivery.count({ where: { recipient: lumeEmail, idempotencyKey: { startsWith: 'password_reset:' } } })).toBe(1);
  });
});

describe('reservas pelo workspace', () => {
  let occurrenceId: string;

  it('reserva, aparece na agenda da equipe e desconta do saldo', async () => {
    const startAt = slot(1, '14:00');
    const endAt = new Date(startAt.getTime() + 2 * 3600_000);
    const res = await http().post('/me/bookings').set(auth(lumeToken)).set('idempotency-key', randomUUID()).send({ contractId, startAt: startAt.toISOString(), endAt: endAt.toISOString() });
    expect(res.status).toBe(201);
    occurrenceId = res.body.occurrences[0].id;
    const agenda = await http().get('/bookings').query({ from: startAt.toISOString(), to: endAt.toISOString() }).set(auth(adminToken)).expect(200);
    expect(agenda.body.find((o: { id: string }) => o.id === occurrenceId)?.booking).toMatchObject({ contractId, source: 'resident' });
  });

  it('outro residente não vê nem cancela', async () => {
    await http().post(`/residents/${xpoId}/access/invite`).set(auth(adminToken)).expect(200);
    await http().post('/resident-auth/password').send({ token: await inviteToken(xpoEmail), password: 'senha-da-xpo' }).expect(204);
    const xpo = (await http().post('/resident-auth/login').send({ email: xpoEmail, password: 'senha-da-xpo' }).expect(200)).body.accessToken;
    await http().get(`/me/contracts/${contractId}`).set(auth(xpo)).expect(404);
    await http().post(`/me/bookings/occurrences/${occurrenceId}/cancel`).set(auth(xpo)).expect(404);
  });

  it('acesso desativado vale na hora', async () => {
    const tmp = (await http().post('/resident-auth/login').send({ email: lumeEmail, password: 'senha-do-lume' })).body.accessToken;
    await http().delete(`/residents/${lumeId}/access`).set(auth(adminToken)).expect(200);
    await http().get('/me').set(auth(tmp)).expect(401);
    await http().post(`/residents/${lumeId}/access/invite`).set(auth(adminToken)).expect(200);
    const again = await http().post('/resident-auth/login').send({ email: lumeEmail, password: 'senha-do-lume' }).expect(200);
    lumeToken = again.body.accessToken;
  });

  it('ajuste de saldo pela equipe e cancelamento pelo residente devolvem as horas', async () => {
    await http().post(`/contracts/${contractId}/adjustments`).set(auth(adminToken)).send({ minutes: 60, note: 'Cortesia' }).expect(201);
    await http().post(`/me/bookings/occurrences/${occurrenceId}/cancel`).set(auth(lumeToken)).expect(200);
    const res = await http().get(`/contracts/${contractId}`).set(auth(adminToken)).expect(200);
    const current = res.body.cycles[0];
    expect(current.adjustedMinutes).toBe(60);
    expect(current.reservedMinutes + current.usedMinutes).toBe(0);
  });

  it('SSE: ticket curto, recusado em rota normal, e evento chega após uma reserva', async () => {
    const { ticket } = (await http().post('/me/events/ticket').set(auth(lumeToken)).expect(200)).body;
    await http().get('/me').set(auth(ticket)).expect(401);
    await http().get('/events').query({ ticket: 'invalido' }).expect(401);

    const server = app.getHttpServer();
    if (!server.listening) await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as { port: number }).port;
    const ctrl = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/events?ticket=${ticket}`, { signal: ctrl.signal });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    let buffer = '';
    const read = (async () => {
      while (!buffer.includes('event: change')) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += new TextDecoder().decode(value);
      }
    })();
    await new Promise((r) => setTimeout(r, 300));
    const startAt = slot(1, '17:00');
    await http().post('/me/bookings').set(auth(lumeToken)).send({ contractId, startAt: startAt.toISOString(), endAt: new Date(startAt.getTime() + 3600_000).toISOString() }).expect(201);
    await Promise.race([read, new Promise((r) => setTimeout(r, 5000))]);
    ctrl.abort();
    expect(buffer).toContain('event: change');
    expect(buffer).toMatch(/"type":"(booking|hours)\.changed"/);
  });
});

describe('reservas pela administração (pelo residente)', () => {
  it('admin vê os horários e reserva pelo residente: desconta do saldo, o residente vê e recebe o convite; equipe não reserva', async () => {
    const day = slot(1, '00:00').toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const avail = await http().get(`/contracts/${contractId}/availability`).query({ from: day, to: day }).set(auth(adminToken)).expect(200);
    expect(avail.body.days[0]).toMatchObject({ date: day });

    const before = (await http().get(`/contracts/${contractId}`).set(auth(adminToken)).expect(200)).body.cycles[0].availableMinutes as number;
    const startAt = slot(1, '08:00');
    const endAt = new Date(startAt.getTime() + 3600_000);
    const body = { startAt: startAt.toISOString(), endAt: endAt.toISOString(), label: 'Ensaio marcado pela casa' };

    const staffEmail = `staff-${run}@coxia.test`;
    const staffUser = await prisma.user.create({ data: { email: staffEmail, name: 'Equipe', passwordHash: await bcrypt.hash('senha-forte-123', 4) } });
    await prisma.organizationMember.create({ data: { organizationId: orgId, userId: staffUser.id, role: 'staff' } });
    const staffToken = (await http().post('/auth/login').send({ email: staffEmail, password: 'senha-forte-123' }).expect(200)).body.accessToken;
    await http().post(`/contracts/${contractId}/bookings`).set(auth(staffToken)).send(body).expect(403);

    const res = await http().post(`/contracts/${contractId}/bookings`).set(auth(adminToken)).set('idempotency-key', randomUUID()).send(body).expect(201);
    const occurrenceId = res.body.occurrences[0].id as string;
    const after = (await http().get(`/contracts/${contractId}`).set(auth(adminToken)).expect(200)).body.cycles[0].availableMinutes as number;
    expect(before - after).toBe(60);

    const agenda = await http().get('/bookings').query({ from: startAt.toISOString(), to: endAt.toISOString() }).set(auth(adminToken)).expect(200);
    expect(agenda.body.find((o: { id: string }) => o.id === occurrenceId)?.booking).toMatchObject({ contractId, source: 'staff' });
    const mine = await http().get(`/me/bookings/occurrences/${occurrenceId}`).set(auth(lumeToken)).expect(200);
    expect(mine.body).toMatchObject({ contractId, label: 'Ensaio marcado pela casa' });
    expect(await prisma.notificationDelivery.count({ where: { recipient: lumeEmail, channel: 'email', payload: { path: ['occurrenceId'], equals: occurrenceId } } })).toBe(1);

    // Mesmo horário de novo: conflito. Sem saldo: recusado como no workspace.
    await http().post(`/contracts/${contractId}/bookings`).set(auth(adminToken)).set('idempotency-key', randomUUID()).send(body).expect(409);
    const long = { startAt: slot(2, '08:00').toISOString(), endAt: new Date(slot(2, '08:00').getTime() + (after + 60) * 60_000).toISOString() };
    const short = await http().post(`/contracts/${contractId}/bookings`).set(auth(adminToken)).set('idempotency-key', randomUUID()).send(long);
    expect(short.status).toBe(422);
    expect(short.body.details).toMatchObject({ code: 'insufficient_hours' });

    // Remarcar: o residente pelo workspace e a equipe pelo painel, sem gastar mais horas.
    const times = (hhmm: string, minutes = 60) => ({ startAt: slot(1, hhmm).toISOString(), endAt: new Date(slot(1, hhmm).getTime() + minutes * 60_000).toISOString() });
    const moved = await http().patch(`/me/bookings/occurrences/${occurrenceId}`).set(auth(lumeToken)).send(times('10:00')).expect(200);
    expect(moved.body).toMatchObject({ id: occurrenceId, startAt: times('10:00').startAt, minutes: 60 });
    const byStaff = await http().patch(`/bookings/occurrences/${occurrenceId}`).set(auth(staffToken)).send(times('11:00')).expect(200);
    expect(byStaff.body).toMatchObject({ startAt: times('11:00').startAt, booking: { contractId } });
    await http().patch(`/bookings/occurrences/${occurrenceId}`).set(auth(staffToken)).send(times('11:15')).expect(422);
    expect((await http().get(`/contracts/${contractId}`).set(auth(adminToken)).expect(200)).body.cycles[0].availableMinutes).toBe(after);

    // Contrato de outra organização não existe para esta.
    await http().post(`/contracts/nao-existe/bookings`).set(auth(adminToken)).send(body).expect(404);
    await http().post(`/me/bookings/occurrences/${occurrenceId}/cancel`).set(auth(lumeToken)).expect(200);
  });
});

describe('senha provisória', () => {
  it('admin define; residente entra, só acessa a troca, troca e segue com o token novo', async () => {
    await http().post(`/residents/${xpoId}/access/password`).set(auth(adminToken)).send({ password: 'curta' }).expect(400);
    const res = await http().post(`/residents/${xpoId}/access/password`).set(auth(adminToken)).send({ password: 'provisoria-123' }).expect(200);
    expect(res.body).toMatchObject({ status: 'active', mustChangePassword: true });

    // sessões antigas caem (iat anterior à senha nova)
    await new Promise((r) => setTimeout(r, 1100));
    await http().post('/resident-auth/login').send({ email: xpoEmail, password: 'senha-da-xpo' }).expect(401);
    const login = await http().post('/resident-auth/login').send({ email: xpoEmail, password: 'provisoria-123' }).expect(200);
    expect(login.body.mustChangePassword).toBe(true);
    const tmp = login.body.accessToken as string;
    const tmpRefresh = login.body.refreshToken as string;

    const me = await http().get('/me').set(auth(tmp)).expect(200);
    expect(me.body).toMatchObject({ mustChangePassword: true, contracts: [] });
    const blocked = await http().get('/me/payments').set(auth(tmp)).expect(403);
    expect(blocked.body.details).toMatchObject({ code: 'password_change_required' });

    await http().post('/resident-auth/change-password').set(auth(tmp)).send({ currentPassword: 'errada-000', newPassword: 'nova-senha-xpo' }).expect(422);
    await http().post('/resident-auth/change-password').set(auth(tmp)).send({ currentPassword: 'provisoria-123', newPassword: 'provisoria-123' }).expect(422);
    const changed = await http().post('/resident-auth/change-password').set(auth(tmp)).send({ currentPassword: 'provisoria-123', newPassword: 'nova-senha-xpo' }).expect(200);
    const fresh = changed.body.accessToken as string;

    await http().get('/me/payments').set(auth(tmp)).expect(401);
    // A sessão da senha provisória acabou; a nova renova normalmente.
    await http().post('/auth/refresh').send({ refreshToken: tmpRefresh }).expect(401);
    const renewed = await http().post('/auth/refresh').send({ refreshToken: changed.body.refreshToken }).expect(200);
    await http().get('/me/payments').set(auth(renewed.body.accessToken)).expect(200);
    await http().get('/me/payments').set(auth(fresh)).expect(200);
    expect((await http().get('/me').set(auth(fresh)).expect(200)).body.mustChangePassword).toBe(false);
    const access = await http().get(`/residents/${xpoId}/access`).set(auth(adminToken)).expect(200);
    expect(access.body).toMatchObject({ status: 'active', mustChangePassword: false });
  });
});

describe('check-in desligado (padrão)', () => {
  it('as telas sabem pelo /me e as rotas de check-in não existem', async () => {
    const token = (await http().post('/resident-auth/login').send({ email: lumeEmail, password: 'senha-do-lume' }).expect(200)).body.accessToken as string;
    const me = await http().get('/me').set(auth(token)).expect(200);
    expect(me.body.features).toEqual({ checkIn: false });
    expect((await http().get('/auth/me').set(auth(adminToken)).expect(200)).body.features).toEqual({ checkIn: false });

    const startAt = slot(2, '10:00');
    const booked = await http().post('/me/bookings').set(auth(token)).send({ contractId, startAt: startAt.toISOString(), endAt: new Date(startAt.getTime() + 3600_000).toISOString() }).expect(201);
    const occId = booked.body.occurrences[0].id as string;
    expect((await http().get(`/me/bookings/occurrences/${occId}`).set(auth(token)).expect(200)).body.canCheckIn).toBe(false);
    await http().post(`/me/bookings/occurrences/${occId}/check-in`).set(auth(token)).expect(404);
    await http().get(`/me/rooms/${spaceId}/check-in`).set(auth(token)).expect(404);
    await http().post(`/bookings/occurrences/${occId}/check-in`).set(auth(adminToken)).expect(404);
  });
});

describe('CORS', () => {
  it('preflight dos uploads aceita o nome do arquivo (x-file-name)', async () => {
    const origin = env.CORS_ORIGINS.split(',')[0]!.trim();
    const res = await http()
      .options(`/residents/${lumeId}/photo`)
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type,x-file-name')
      .expect(204);
    expect(res.headers['access-control-allow-origin']).toBe(origin);
    expect(res.headers['access-control-allow-headers']).toContain('x-file-name');
  });
});

describe('pagamentos do residente', () => {
  const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');

  it('marca como pago com comprovante, abre o comprovante e remove uma cobrança errada', async () => {
    const resident = await prisma.resident.findUniqueOrThrow({ where: { id: lumeId } });
    const mk = (competence: string) =>
      prisma.income.create({
        data: { organizationId: orgId, source: 'room_rental', description: 'Mensalidade Sala Média', amountCents: 90000, expectedOn: new Date(`${competence}-01T00:00:00Z`), contractId, contactId: resident.contactId, competence },
      });
    const first = await mk('2099-01');
    const second = await mk('2099-02');

    await http().post(`/incomes/${first!.id}/receive`).set(auth(adminToken)).send({ amountCents: 85000, receivedOn: '2026-11-20' }).expect(200);
    await http().post(`/incomes/${first!.id}/proof`).set(auth(adminToken)).set('content-type', 'application/pdf').send(Buffer.from('não é pdf')).expect(422);
    await http().post(`/incomes/${first!.id}/proof`).set(auth(adminToken)).set('content-type', 'image/png').set('x-file-name', encodeURIComponent('pix novembro.png')).send(PNG).expect(201);
    const file = await http().get(`/incomes/${first!.id}/proof`).set(auth(adminToken)).expect(200);
    expect(file.headers['content-type']).toBe('image/png');

    const details = await http().get(`/residents/${lumeId}`).set(auth(adminToken)).expect(200);
    const paid = details.body.payments.find((p: { id: string }) => p.id === first!.id);
    expect(paid).toMatchObject({ status: 'received', amountCents: 85000, expectedAmountCents: 90000, proof: { fileName: 'pix novembro.png' } });

    if (second) {
      await http().post(`/incomes/${second.id}/cancel`).set(auth(adminToken)).expect(200);
      const after = await http().get(`/residents/${lumeId}`).set(auth(adminToken)).expect(200);
      expect(after.body.payments.some((p: { id: string }) => p.id === second.id)).toBe(false);
    }
    // residente não envia nem vê comprovante pelas rotas da equipe
    const token = (await http().post('/resident-auth/login').send({ email: lumeEmail, password: 'senha-do-lume' }).expect(200)).body.accessToken as string;
    await http().get(`/incomes/${first!.id}/proof`).set(auth(token)).expect(403);
  });
});

describe('agenda e configurações do residente', () => {
  const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');

  it('reserva com nome e descrição internos: o residente vê, a equipe não', async () => {
    const token = (await http().post('/resident-auth/login').send({ email: lumeEmail, password: 'senha-do-lume' }).expect(200)).body.accessToken as string;
    const startAt = slot(3, '09:00');
    const res = await http()
      .post('/me/bookings')
      .set(auth(token))
      .send({ contractId, startAt: startAt.toISOString(), endAt: new Date(startAt.getTime() + 3600_000).toISOString(), label: 'Ensaio geral', notes: 'Levar figurino' })
      .expect(201);
    const occId = res.body.occurrences[0].id as string;
    const mine = await http().get(`/me/bookings/occurrences/${occId}`).set(auth(token)).expect(200);
    expect(mine.body).toMatchObject({ label: 'Ensaio geral', notes: 'Levar figurino' });

    const day = startAt.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const avail = await http().get(`/me/contracts/${contractId}/availability`).query({ from: day, to: day }).set(auth(token)).expect(200);
    expect(avail.body.busy.find((b: { occurrenceId: string | null }) => b.occurrenceId === occId)).toMatchObject({ mine: true, label: 'Ensaio geral' });

    await http().patch(`/me/bookings/${mine.body.bookingId}`).set(auth(token)).send({ label: 'Ensaio aberto', notes: null }).expect(200);
    expect((await http().get(`/me/bookings/occurrences/${occId}`).set(auth(token)).expect(200)).body).toMatchObject({ label: 'Ensaio aberto', notes: null });

    // agenda da equipe: o nome do residente, não o rótulo interno
    const agenda = await http().get('/bookings').query({ from: startAt.toISOString(), to: new Date(startAt.getTime() + 3600_000).toISOString() }).set(auth(adminToken)).expect(200);
    const staffView = agenda.body.find((o: { id: string }) => o.id === occId);
    expect(staffView.booking.title).toBe('Coletivo Lume');
    expect(JSON.stringify(staffView)).not.toContain('Ensaio aberto');
  });

  it('foto e troca do e-mail de acesso (com a senha atual)', async () => {
    const token = (await http().post('/resident-auth/login').send({ email: lumeEmail, password: 'senha-do-lume' }).expect(200)).body.accessToken as string;
    await http().post('/me/photo').set(auth(token)).set('content-type', 'image/png').send(PNG).expect(201);
    expect((await http().get('/me').set(auth(token)).expect(200)).body.resident.photoUpdatedAt).toBeTruthy();
    expect((await http().get('/me/photo').set(auth(token)).expect(200)).headers['content-type']).toBe('image/png');

    const newEmail = `lume-novo-${run}@residente.test`;
    await http().post('/me/email').set(auth(token)).send({ email: newEmail, currentPassword: 'errada-000' }).expect(422);
    await http().post('/me/email').set(auth(token)).send({ email: xpoEmail, currentPassword: 'senha-do-lume' }).expect(409);
    await http().post('/me/email').set(auth(token)).send({ email: newEmail.toUpperCase(), currentPassword: 'senha-do-lume' }).expect(200);
    await http().post('/resident-auth/login').send({ email: lumeEmail, password: 'senha-do-lume' }).expect(401);
    await http().post('/resident-auth/login').send({ email: newEmail, password: 'senha-do-lume' }).expect(200);
    const detail = await http().get(`/residents/${lumeId}`).set(auth(adminToken)).expect(200);
    expect(detail.body.resident.email).toBe(newEmail);
  });
});

describe('redefinir senha da equipe', () => {
  it('esqueci a senha → link por e-mail → senha nova; link vale uma vez e derruba a sessão antiga', async () => {
    const oldToken = adminToken;
    const oldRefresh = (await http().post('/auth/login').send({ email: adminEmail, password: 'senha-forte-123' }).expect(200)).body.refreshToken as string;
    await http().post('/auth/forgot').send({ email: `ninguem-${run}@coxia.test` }).expect(204);
    await http().post('/auth/forgot').send({ email: adminEmail.toUpperCase() }).expect(204);
    const delivery = await prisma.notificationDelivery.findFirstOrThrow({ where: { recipient: adminEmail, idempotencyKey: { startsWith: 'staff_password_reset:' } } });
    expect(delivery).toMatchObject({ channel: 'email' });
    const token = (delivery.payload as { template: string; token: string }).token;
    expect((delivery.payload as { template: string }).template).toBe('staff_access');

    await http().post('/auth/password').send({ token, password: 'curta' }).expect(422);
    // ainda valia: a sessão antiga continua até a senha mudar
    await http().get('/auth/me').set(auth(oldToken)).expect(200);
    await new Promise((r) => setTimeout(r, 1100));
    await http().post('/auth/password').send({ token, password: 'senha-nova-da-admin' }).expect(204);
    await http().post('/auth/password').send({ token, password: 'outra-senha-123' }).expect(422);

    await http().get('/auth/me').set(auth(oldToken)).expect(401);
    await http().post('/auth/refresh').send({ refreshToken: oldRefresh }).expect(401);
    await http().post('/auth/login').send({ email: adminEmail, password: 'senha-forte-123' }).expect(401);
    const login = await http().post('/auth/login').send({ email: adminEmail, password: 'senha-nova-da-admin' }).expect(200);
    await http().get('/auth/me').set(auth(login.body.accessToken)).expect(200);
  });
});

describe('boas-vindas da equipe', () => {
  it('nova pessoa sem senha recebe o e-mail de boas-vindas e cria a senha pelo link', async () => {
    const admin = (await http().post('/auth/login').send({ email: adminEmail, password: 'senha-nova-da-admin' }).expect(200)).body.accessToken as string;
    const email = `nova-${run}@coxia.test`;
    await http().post('/organization/team').set(auth(admin)).send({ name: 'Bia Nova', email, role: 'staff' }).expect(201);
    await http().post('/auth/login').send({ email, password: 'qualquer-coisa' }).expect(401);

    const delivery = await prisma.notificationDelivery.findFirstOrThrow({ where: { recipient: email, idempotencyKey: { startsWith: 'staff_welcome:' } } });
    expect(delivery.payload).toMatchObject({ template: 'staff_access', purpose: 'welcome', roleLabel: 'Equipe', loginEmail: email, hasInitialPassword: false });
    const token = (delivery.payload as { token: string }).token;
    await http().post('/auth/password').send({ token, password: 'senha-da-bia-123' }).expect(204);
    await http().post('/auth/login').send({ email, password: 'senha-da-bia-123' }).expect(200);

    // com senha inicial: ela vale, e o e-mail avisa
    const other = `outra-${run}@coxia.test`;
    await http().post('/organization/team').set(auth(admin)).send({ name: 'Caio', email: other, role: 'admin', password: 'inicial-caio-1' }).expect(201);
    await http().post('/auth/login').send({ email: other, password: 'inicial-caio-1' }).expect(200);
    const d2 = await prisma.notificationDelivery.findFirstOrThrow({ where: { recipient: other, idempotencyKey: { startsWith: 'staff_welcome:' } } });
    expect(d2.payload).toMatchObject({ purpose: 'welcome', roleLabel: 'Administração', hasInitialPassword: true });
    await prisma.user.deleteMany({ where: { email: { in: [email, other] } } });
  });
});

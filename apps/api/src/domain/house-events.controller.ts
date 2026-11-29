import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { HouseEventService } from '@coxia/domain';
import type { z } from 'zod';
import { type AuthUser, CurrentUser, Public, Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { SubmitThrottle } from './quote-requests.controller';
import {
  audienceSchema,
  cafeSalesSchema,
  houseEventPatchSchema,
  houseEventSchema,
  houseEventsQuery,
  houseEventVendorPatchSchema,
  houseEventVendorSchema,
  publicCheckinSchema,
  webActor,
} from './schemas';

const v = <S extends z.ZodType>(s: S) => new ZodValidationPipe(s);

type EventView = Awaited<ReturnType<HouseEventService['get']>>;

/** Leitor (viewer) não vê o telefone dos feirantes. */
function forRole(user: AuthUser, e: EventView): EventView {
  return user.role === 'viewer' ? { ...e, vendors: e.vendors.map((x) => ({ ...x, contact: { ...x.contact, phone: '' } })) } : e;
}

/**
 * Eventos da casa. Toda a equipe vê; evento, feirantes, taxas e café (dinheiro) são da
 * administração; o público do evento qualquer pessoa da equipe registra.
 */
@Controller('house-events')
export class HouseEventsController {
  constructor(private readonly events: HouseEventService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query(v(houseEventsQuery)) q: z.infer<typeof houseEventsQuery>) {
    return this.events.list(user.organizationId, q);
  }

  @Get(':id')
  async get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return forRole(user, await this.events.get(user.organizationId, id));
  }

  /** Check-ins do público. Leitor não vê os nomes. */
  @Get(':id/check-ins')
  async checkins(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const rows = await this.events.checkins(user.organizationId, id);
    return user.role === 'viewer' ? rows.map((r) => ({ ...r, name: null })) : rows;
  }

  @Roles('owner', 'admin')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body(v(houseEventSchema)) body: z.infer<typeof houseEventSchema>) {
    return this.events.create(user.organizationId, body, webActor(user));
  }

  @Roles('owner', 'admin')
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(v(houseEventPatchSchema)) body: z.infer<typeof houseEventPatchSchema>) {
    return this.events.update(user.organizationId, id, body, webActor(user));
  }

  @Roles('owner', 'admin')
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.events.cancel(user.organizationId, id, webActor(user));
  }

  @Roles('owner', 'admin')
  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.events.remove(user.organizationId, id, webActor(user));
    return { ok: true };
  }

  @Roles('owner', 'admin')
  @Post(':id/vendors')
  addVendor(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(v(houseEventVendorSchema)) body: z.infer<typeof houseEventVendorSchema>) {
    const { contactId, newContact, ...input } = body;
    return this.events.addVendor(user.organizationId, id, contactId ? { contactId } : { newContact: newContact! }, input, webActor(user));
  }

  @Roles('owner', 'admin')
  @Patch(':id/vendors/:vendorId')
  updateVendor(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('vendorId') vendorId: string,
    @Body(v(houseEventVendorPatchSchema)) body: z.infer<typeof houseEventVendorPatchSchema>,
  ) {
    return this.events.updateVendor(user.organizationId, id, vendorId, body, webActor(user));
  }

  @Roles('owner', 'admin')
  @Delete(':id/vendors/:vendorId')
  async removeVendor(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('vendorId') vendorId: string) {
    await this.events.removeVendor(user.organizationId, id, vendorId, webActor(user));
    return { ok: true };
  }

  @Roles('owner', 'admin')
  @Put(':id/cafe-sales')
  setCafe(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(v(cafeSalesSchema)) body: z.infer<typeof cafeSalesSchema>) {
    return this.events.setCafeSales(user.organizationId, id, body.cents, webActor(user));
  }

  @Roles('owner', 'admin', 'staff')
  @Put(':id/audience')
  setAudience(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(v(audienceSchema)) body: z.infer<typeof audienceSchema>) {
    return this.events.setAudience(user.organizationId, id, body.count, webActor(user));
  }
}

/**
 * Página do QR code no site (casakaju.com/eventos/<código>, sem login): dados do evento e
 * feirantes (sem telefone nem valores) e o check-in do público. A organização sai do evento.
 */
@Public()
@Controller('public/house-events')
export class PublicHouseEventsController {
  /** 30 check-ins por IP em 10 min (o Wi-Fi da casa põe todo o público atrás de um IP) e 600 no total. */
  private readonly throttle = new SubmitThrottle(10 * 60_000, 30, 600);

  constructor(private readonly events: HouseEventService) {}

  @Get(':code')
  get(@Param('code') code: string) {
    return this.events.publicView(code);
  }

  @Post(':code/check-ins')
  @HttpCode(201)
  async checkIn(@Param('code') code: string, @Body(v(publicCheckinSchema)) body: z.infer<typeof publicCheckinSchema>, @Req() req: { ip?: string }) {
    // Robô: responde como se tivesse dado certo, sem gravar.
    if (body.website) return { ok: true };
    this.throttle.hit(req.ip ?? 'unknown');
    const { website: _honeypot, ...input } = body;
    await this.events.checkIn(code, input);
    return { ok: true };
  }
}

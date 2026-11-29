import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import { AttendanceService } from '@coxia/domain';
import type { z } from 'zod';
import { type AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { attendanceMarkSchema, attendanceQuery, webActor } from './schemas';

/** Presença da administração (ponto por período): só owner e admin; cada um marca a sua e vê a de todos. */
@Roles('owner', 'admin')
@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get()
  month(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(attendanceQuery)) q: z.infer<typeof attendanceQuery>) {
    return this.attendance.month(user.organizationId, q.month);
  }

  /** Marca ou desmarca a própria presença (hoje ou até 7 dias atrás). */
  @Put()
  mark(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(attendanceMarkSchema)) body: z.infer<typeof attendanceMarkSchema>) {
    return this.attendance.mark(user.organizationId, user.memberId, body, webActor(user));
  }
}

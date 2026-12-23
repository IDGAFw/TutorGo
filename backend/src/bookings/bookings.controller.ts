import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { AuthUser } from '../common/auth.types';
import { CurrentUser, Roles } from '../common/decorators';
import { CreateBookingDto, ListBookingsDto, MessageDto, ReasonDto, ReviewDto } from './bookings.dto';
import { BookingsService } from './bookings.service';

@ApiTags('bookings')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('bookings')
export class BookingsController {
  constructor(private readonly svc: BookingsService) {}

  @Post() @Roles('student')
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateBookingDto) { return this.svc.create(u, dto); }

  @Get() @Roles('student', 'tutor')
  list(@CurrentUser() u: AuthUser, @Query() q: ListBookingsDto) { return this.svc.listMine(u, q.status); }

  @Get(':id') @Roles('student', 'tutor')
  get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.getForParticipant(u, id); }

  @Post(':id/accept') @Roles('tutor')
  accept(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.accept(u, id); }

  @Post(':id/decline') @Roles('tutor')
  decline(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) { return this.svc.decline(u, id, dto.reason); }

  @Post(':id/cancel') @Roles('student', 'tutor')
  cancel(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) { return this.svc.cancel(u, id, dto.reason); }

  @Post(':id/complete') @Roles('tutor')
  complete(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.complete(u, id); }

  @Post(':id/review') @Roles('student')
  review(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewDto) { return this.svc.review(u, id, dto); }

  @Get(':id/messages') @Roles('student', 'tutor')
  messages(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.readMessages(u, id); }

  @Post(':id/messages') @Roles('student', 'tutor')
  send(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MessageDto) { return this.svc.sendMessage(u, id, dto.body); }
}

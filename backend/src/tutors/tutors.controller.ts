import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { AuthUser } from '../common/auth.types';
import { CurrentUser, Roles } from '../common/decorators';
import { SearchDto, SetAvailabilityDto, SetSubjectsDto, SlotsQueryDto, TimeOffDto, UpsertProfileDto } from './tutors.dto';
import { TutorsService } from './tutors.service';

@ApiTags('catalog')
@Controller()
export class CatalogController {
  constructor(private readonly tutors: TutorsService) {}

  @Get('subjects')
  subjects() {
    return this.tutors.listSubjects();
  }

  @Get('tutors')
  search(@Query() q: SearchDto) {
    return this.tutors.search(q);
  }

  @Get('tutors/:id')
  profile(@Param('id', ParseUUIDPipe) id: string) {
    return this.tutors.getPublicProfile(id);
  }

  @Get('tutors/:id/slots')
  slots(@Param('id', ParseUUIDPipe) id: string, @Query() q: SlotsQueryDto) {
    return this.tutors.getSlots(id, new Date(q.from), new Date(q.to), q.duration ?? 60);
  }
}

@ApiTags('tutor-self')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tutor')
@Controller('tutor/me')
export class TutorSelfController {
  constructor(private readonly tutors: TutorsService) {}

  @Get('profile') get(@CurrentUser() u: AuthUser) { return this.tutors.getOwnProfile(u.id); }
  @Put('profile') put(@CurrentUser() u: AuthUser, @Body() dto: UpsertProfileDto) { return this.tutors.upsertProfile(u.id, dto); }
  @Put('subjects') subjects(@CurrentUser() u: AuthUser, @Body() dto: SetSubjectsDto) { return this.tutors.setSubjects(u.id, dto); }
  @Get('availability') avail(@CurrentUser() u: AuthUser) { return this.tutors.getAvailability(u.id); }
  @Put('availability') setAvail(@CurrentUser() u: AuthUser, @Body() dto: SetAvailabilityDto) { return this.tutors.setAvailability(u.id, dto); }
  @Get('time-off') timeOff(@CurrentUser() u: AuthUser) { return this.tutors.listTimeOff(u.id); }
  @Post('time-off') addTimeOff(@CurrentUser() u: AuthUser, @Body() dto: TimeOffDto) { return this.tutors.addTimeOff(u.id, dto); }
  @Delete('time-off/:id') @HttpCode(204)
  removeTimeOff(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.tutors.removeTimeOff(u.id, id); }
}

@ApiTags('favorites')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('student')
@Controller('favorites')
export class FavoritesController {
  constructor(private readonly tutors: TutorsService) {}

  @Get() list(@CurrentUser() u: AuthUser) { return this.tutors.listFavorites(u.id); }
  @Put(':tutorId') @HttpCode(204)
  async add(@CurrentUser() u: AuthUser, @Param('tutorId', ParseUUIDPipe) id: string) { await this.tutors.addFavorite(u.id, id); }
  @Delete(':tutorId') @HttpCode(204)
  async remove(@CurrentUser() u: AuthUser, @Param('tutorId', ParseUUIDPipe) id: string) { await this.tutors.removeFavorite(u.id, id); }
}

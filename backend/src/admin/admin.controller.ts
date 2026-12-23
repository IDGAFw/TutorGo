import { BadRequestException, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { AuthUser } from '../common/auth.types';
import { CurrentUser, Roles } from '../common/decorators';
import { AdminService } from './admin.service';

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class AdminController {
  constructor(private readonly svc: AdminService) {}

  @Get('admin/users') @Roles('admin')
  users(@Query('role') role?: string) {
    if (role && !['student', 'tutor', 'admin'].includes(role)) throw new BadRequestException('Invalid role');
    return this.svc.listUsers(role);
  }

  @Post('admin/users/:id/deactivate') @HttpCode(200) @Roles('admin')
  deactivate(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.setActive(a, id, false); }

  @Post('admin/users/:id/activate') @HttpCode(200) @Roles('admin')
  activate(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.setActive(a, id, true); }

  @Post('admin/reviews/:id/hide') @HttpCode(200) @Roles('admin')
  hide(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.hideReview(a, id); }

  @Get('admin/reconciliation') @Roles('admin')
  reconciliation() { return this.svc.reconciliation(); }

  @Get('admin/audit-log') @Roles('admin')
  audit() { return this.svc.auditLog(); }

  @Post('admin/payouts/:id/advance') @HttpCode(200) @Roles('admin')
  advance(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.advancePayout(a, id); }

  @Get('tutor/me/payouts') @Roles('tutor')
  payouts(@CurrentUser() u: AuthUser) { return this.svc.listOwnPayouts(u.id); }
}

@Module({ controllers: [AdminController], providers: [AdminService] })
export class AdminModule {}

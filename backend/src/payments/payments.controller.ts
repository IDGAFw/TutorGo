import { Body, Controller, Headers, HttpCode, Module, Param, ParseUUIDPipe, Post, RawBodyRequest, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsUUID } from 'class-validator';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { AuthUser } from '../common/auth.types';
import { CurrentUser, Roles } from '../common/decorators';
import { PaymentsService } from './payments.service';

class CheckoutDto { @IsUUID() bookingId: string; }
class SandboxPayDto { @IsIn(['success', 'fail']) outcome: 'success' | 'fail'; }

@ApiTags('payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly svc: PaymentsService) {}

  @Post('checkout') @ApiBearerAuth() @UseGuards(JwtAuthGuard, RolesGuard) @Roles('student')
  checkout(@CurrentUser() u: AuthUser, @Body() dto: CheckoutDto) { return this.svc.checkout(u, dto.bookingId); }

  @Post(':id/sandbox-pay') @HttpCode(200) @ApiBearerAuth() @UseGuards(JwtAuthGuard, RolesGuard) @Roles('student')
  sandbox(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SandboxPayDto) {
    return this.svc.sandboxPay(u, id, dto.outcome);
  }

  /** Provider callback: authenticated only by the HMAC signature over the raw body. */
  @Post('webhook') @HttpCode(200)
  webhook(@Req() req: RawBodyRequest<Request>, @Headers('x-signature') signature?: string) {
    return this.svc.handleWebhook(req.rawBody, signature);
  }
}

@Module({ controllers: [PaymentsController], providers: [PaymentsService], exports: [PaymentsService] })
export class PaymentsModule {}

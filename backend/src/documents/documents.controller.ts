import {
  BadRequestException, Body, Controller, Get, Module, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Response } from 'express';
import { memoryStorage } from 'multer';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { AuthUser } from '../common/auth.types';
import { CurrentUser, Roles } from '../common/decorators';
import { DocumentsService, MAX_DOC_BYTES } from './documents.service';

class ReviewDocDto {
  @IsIn(['approved', 'rejected']) decision: 'approved' | 'rejected';
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

@ApiTags('documents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class DocumentsController {
  constructor(private readonly svc: DocumentsService) {}

  @Post('tutor/me/documents') @Roles('tutor') @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_DOC_BYTES, files: 1 } }))
  upload(@CurrentUser() u: AuthUser, @UploadedFile() file?: Express.Multer.File) { return this.svc.upload(u, file); }

  @Get('tutor/me/documents') @Roles('tutor')
  own(@CurrentUser() u: AuthUser) { return this.svc.listOwn(u.id); }

  @Get('documents/:id/file') @Roles('tutor', 'admin')
  async file(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const f = await this.svc.download(u, id);
    res.set({
      'Content-Type': f.mime,
      'Content-Disposition': `attachment; filename="${encodeURIComponent(f.name)}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    res.send(f.buffer);
  }

  @Get('admin/documents') @Roles('admin')
  adminList(@Query('status') status?: string) {
    if (status && !['pending', 'approved', 'rejected'].includes(status)) throw new BadRequestException('Invalid status');
    return this.svc.listForAdmin(status);
  }

  @Post('admin/documents/:id/review') @Roles('admin')
  review(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewDocDto) {
    return this.svc.review(u, id, dto.decision, dto.reason);
  }
}

@Module({ controllers: [DocumentsController], providers: [DocumentsService], exports: [DocumentsService] })
export class DocumentsModule {}

import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { AdminModule } from './admin/admin.controller';
import { AuthModule } from './auth/auth.module';
import { BookingsModule } from './bookings/bookings.module';
import { DatabaseModule } from './db/database';
import { DocumentsModule } from './documents/documents.controller';
import { NotificationsModule } from './notifications/notifications.controller';
import { PaymentsModule } from './payments/payments.controller';
import { TutorsModule } from './tutors/tutors.module';
import { HealthController } from './health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: Number(process.env.THROTTLE_LIMIT ?? 600) }]),
    ScheduleModule.forRoot(),
    DatabaseModule,
    AuthModule,
    TutorsModule,
    BookingsModule,
    PaymentsModule,
    DocumentsModule,
    NotificationsModule,
    AdminModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}

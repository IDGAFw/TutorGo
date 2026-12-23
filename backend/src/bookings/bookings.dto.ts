import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';

export class CreateBookingDto {
  @IsUUID() tutorId: string;
  @IsInt() subjectId: number;
  @IsOptional() @IsString() @MaxLength(60) level?: string;
  @IsISO8601() startsAt: string;
  @IsOptional() @IsInt() @Min(30) @Max(180) durationMinutes?: number;
  @IsIn(['online', 'offline']) format: 'online' | 'offline';
  // Client-generated idempotency key: a retry with the same key returns the same booking (FR-09).
  @IsString() @Length(8, 100) clientRequestKey: string;
}

export class ReasonDto {
  @IsString() @Length(1, 500) reason: string;
}

export class ReviewDto {
  @IsInt() @Min(1) @Max(5) rating: number;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(1, 2000) comment: string;
}

export class MessageDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @Length(1, 2000) body: string;
}

export class ListBookingsDto {
  @IsOptional() @IsIn(['pending', 'confirmed', 'cancelled', 'completed']) status?: string;
}

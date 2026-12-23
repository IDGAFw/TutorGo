import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString,
  IsUrl, Length, Matches, Max, MaxLength, Min, ValidateNested, Validate, ValidatorConstraint, ValidatorConstraintInterface,
} from 'class-validator';
import { IANAZone } from 'luxon';

@ValidatorConstraint({ name: 'ianaZone' })
class IanaZone implements ValidatorConstraintInterface {
  validate(v: unknown) {
    return typeof v === 'string' && IANAZone.isValidZone(v);
  }
  defaultMessage() {
    return 'timezone must be a valid IANA zone, e.g. Asia/Almaty';
  }
}

export class UpsertProfileDto {
  @IsString() @Length(10, 3000) bio: string;
  @IsString() @Length(2, 500) education: string;
  @IsInt() @Min(0) @Max(60) experienceYears: number;
  @IsInt() @Min(1) @Max(1_000_000) hourlyRate: number;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @Validate(IanaZone) timezone?: string;
  @IsArray() @ArrayMinSize(1) @ArrayUnique() @IsIn(['online', 'offline'], { each: true }) formats: ('online' | 'offline')[];
  @IsOptional() @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(500) meetingUrl?: string;
}

export class TutorSubjectDto {
  @IsInt() subjectId: number;
  @IsString() @Length(1, 60) level: string;
  @IsInt() @Min(1) @Max(1_000_000) price: number;
}

export class SetSubjectsDto {
  @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => TutorSubjectDto) subjects: TutorSubjectDto[];
}

export class WindowDto {
  @IsInt() @Min(1) @Max(7) weekday: number;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) start: string;
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/) end: string;
}

export class SetAvailabilityDto {
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => WindowDto) windows: WindowDto[];
}

export class TimeOffDto {
  @IsISO8601() startsAt: string;
  @IsISO8601() endsAt: string;
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

const toInt = ({ value }: { value: unknown }) => (value === undefined || value === '' ? undefined : Number(value));
const toNum = toInt;

export class SearchDto {
  @IsOptional() @IsString() @MaxLength(60) subject?: string;
  @IsOptional() @Transform(toInt) @IsInt() @Min(0) minPrice?: number;
  @IsOptional() @Transform(toInt) @IsInt() @Min(0) maxPrice?: number;
  @IsOptional() @Transform(toNum) @Min(0) @Max(5) minRating?: number;
  @IsOptional() @IsIn(['online', 'offline']) format?: 'online' | 'offline';
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) availableOn?: string;
  @IsOptional() @Transform(({ value }) => value === 'true' || value === true) @IsBoolean() verifiedOnly?: boolean;
  @IsOptional() @Transform(toInt) @IsInt() @Min(1) page?: number;
  @IsOptional() @Transform(toInt) @IsInt() @Min(1) @Max(50) pageSize?: number;
}

export class SlotsQueryDto {
  @IsISO8601() from: string;
  @IsISO8601() to: string;
  @IsOptional() @Transform(toInt) @IsInt() @Min(30) @Max(180) duration?: number;
}

import { IsEmail, IsIn, IsString, Length, MaxLength, MinLength } from 'class-validator';

export class RegisterDto {
  @IsEmail() @MaxLength(254) email: string;
  @IsString() @MinLength(8) @MaxLength(72) password: string;
  @IsString() @Length(2, 120) fullName: string;
  // Public registration allows only student/tutor; admin accounts are never self-registered (T-01).
  @IsIn(['student', 'tutor']) role: 'student' | 'tutor';
}

export class LoginDto {
  @IsEmail() email: string;
  @IsString() @MaxLength(72) password: string;
}

export class RefreshDto {
  @IsString() @Length(20, 200) refreshToken: string;
}

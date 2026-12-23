export type Role = 'student' | 'tutor' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  fullName: string;
}

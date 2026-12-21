import { Check, Column, Entity, PrimaryColumn, Unique } from 'typeorm';

export type UserStatus =
  | 'pending'
  | 'active'
  | 'blocked'
  | 'deleting'
  | 'deleted';

@Entity('users')
@Unique('users_email_key', ['email'])
@Check(
  'users_status_check',
  "status IN ('pending','active','blocked','deleting','deleted')",
)
export class User {
  @PrimaryColumn('uuid') id: string;

  @Column({ length: 254 }) email: string;

  @Column({ name: 'password_hash', select: false }) passwordHash: string;

  @Column('text') status: UserStatus;
}

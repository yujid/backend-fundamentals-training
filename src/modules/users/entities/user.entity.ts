import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

export const userStatuses = [
  'pending',
  'active',
  'blocked',
  'deleting',
  'deleted',
] as const;
export type UserStatus = (typeof userStatuses)[number];

@Entity('users')
@Unique('users_email_key', ['email'])
@Unique('users_photo_key_key', ['photoKey'])
@Check(
  'users_display_name_check',
  "char_length(display_name) BETWEEN 1 AND 80 AND display_name !~ U&'[\\0001-\\001F\\007F-\\009F]'",
)
@Check(
  'users_status_check',
  "status IN ('pending','active','blocked','deleting','deleted')",
)
export class User {
  @PrimaryColumn('uuid') id: string;

  @Column({ length: 254 }) email: string;

  @Column({ name: 'password_hash', select: false }) passwordHash: string;

  @Column('text', {
    name: 'display_name',
    nullable: true,
    transformer: {
      to: (name: string | null | undefined) =>
        name?.trim().normalize('NFC') ?? name,
      from: (name: string | null) => name,
    },
  })
  displayName: string | null;

  @Column('text', { name: 'photo_key', nullable: true, select: false })
  photoKey: string | null;

  @Column('text') status: UserStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz', update: false })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

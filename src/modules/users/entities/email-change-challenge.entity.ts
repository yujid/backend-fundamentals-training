import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryColumn,
} from 'typeorm';
import type { ConfirmationMethod } from '@/core/config/config.types';
import { User } from './user.entity';

@Entity('email_change_challenges')
@Index('email_change_pending_user_key', ['userId'], {
  unique: true,
  where: 'consumed_at IS NULL',
})
@Check('email_change_method_check', "method IN ('otp','magic_link')")
@Check('email_change_attempts_check', 'attempts BETWEEN 0 AND 5')
@Check('email_change_hash_check', 'octet_length(secret_hash) = 32')
@Check(
  'email_change_consumed_check',
  '(consumed_at IS NULL) = (consumed_reason IS NULL)',
)
@Check(
  'email_change_reason_check',
  "consumed_reason IN ('confirmed','replaced','attempts_exhausted','email_conflict','admin_override','user_inactive')",
)
export class EmailChangeChallenge {
  @PrimaryColumn('uuid') id: string;

  @ForeignKey(() => User, { onDelete: 'CASCADE', name: 'email_change_user_fk' })
  @Column('uuid', { name: 'user_id' })
  userId: string;

  @Column({ name: 'new_email', length: 254 }) newEmail: string;

  @Column('text') method: ConfirmationMethod;

  @Column('bytea', { name: 'secret_hash' }) secretHash: Buffer;

  @Column('timestamptz', { name: 'last_sent_at' }) lastSentAt: Date;

  @Column({ default: 0 }) attempts: number;

  @Column('timestamptz', { name: 'consumed_at', nullable: true })
  consumedAt: Date | null;

  @Column('text', { name: 'consumed_reason', nullable: true })
  consumedReason:
    | 'confirmed'
    | 'replaced'
    | 'attempts_exhausted'
    | 'email_conflict'
    | 'admin_override'
    | 'user_inactive'
    | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

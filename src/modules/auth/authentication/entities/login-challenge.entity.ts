import {
  Check,
  Column,
  Entity,
  ForeignKey,
  Index,
  PrimaryColumn,
} from 'typeorm';
import type { ConfirmationMethod } from '@/core/config/config.types';
import { User } from '../../../users/entities/user.entity';

@Entity('login_challenges')
@Check('login_method_check', "method IN ('otp','magic_link')")
@Check('login_attempts_check', 'attempts BETWEEN 0 AND 5')
@Check('login_secret_check', 'octet_length(secret_hash) = 32')
@Check(
  'login_reason_check',
  "consumed_reason IN ('confirmed','replaced','attempts_exhausted','user_inactive')",
)
@Index('login_challenges_pending_user_key', ['userId'], {
  unique: true,
  where: 'consumed_reason IS NULL',
})
export class LoginChallenge {
  @PrimaryColumn('uuid') id: string;

  @Index('login_challenges_user_id_idx')
  @ForeignKey(() => User, { onDelete: 'CASCADE', name: 'login_user_fk' })
  @Column('uuid', { name: 'user_id' })
  userId: string;

  @Column('text') method: ConfirmationMethod;

  @Column('bytea', { name: 'secret_hash' }) secretHash: Buffer;

  @Column({ default: 0 }) attempts: number;

  @Column('timestamptz', { name: 'last_sent_at' }) lastSentAt: Date;

  @Column('text', { name: 'consumed_reason', nullable: true })
  consumedReason:
    | 'confirmed'
    | 'replaced'
    | 'attempts_exhausted'
    | 'user_inactive'
    | null;
}

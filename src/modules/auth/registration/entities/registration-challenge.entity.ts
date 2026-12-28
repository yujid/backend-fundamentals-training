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

@Entity('registration_challenges')
@Check('registration_method_check', "method IN ('otp','magic_link')")
@Check('registration_attempts_check', 'attempts BETWEEN 0 AND 5')
@Check('registration_secret_check', 'octet_length(secret_hash) = 32')
export class RegistrationChallenge {
  @PrimaryColumn('uuid') id: string;

  @Index('registration_challenges_user_id_idx', { unique: true })
  @ForeignKey(() => User, { onDelete: 'CASCADE', name: 'registration_user_fk' })
  @Column('uuid', { name: 'user_id' })
  userId: string;

  @Column('text') method: ConfirmationMethod;

  @Index('registration_link_idx', { where: "method = 'magic_link'" })
  @Column('bytea', { name: 'secret_hash' })
  secretHash: Buffer;

  @Column({ default: 0 }) attempts: number;

  @Column('timestamptz', { name: 'last_sent_at' }) lastSentAt: Date;

  @Column('timestamptz', { name: 'consumed_at', nullable: true })
  consumedAt: Date | null;
}

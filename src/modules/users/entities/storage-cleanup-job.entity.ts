import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('storage_cleanup_jobs')
@Index('storage_cleanup_due_idx', ['nextAttemptAt'], {
  where: "status = 'queued'",
})
@Check(
  'storage_cleanup_reason_check',
  "reason IN ('photo_replaced','photo_cleared','orphan_upload')",
)
@Check(
  'storage_cleanup_status_check',
  "status IN ('queued','succeeded','failed')",
)
@Check('storage_cleanup_attempts_check', 'attempts BETWEEN 0 AND 5')
export class StorageCleanupJob {
  @PrimaryColumn('uuid') id: string;

  @Column('text', { name: 'object_key', unique: true }) objectKey: string;

  @Column('text') reason: 'photo_replaced' | 'photo_cleared' | 'orphan_upload';

  @Column('text', { default: 'queued' }) status:
    | 'queued'
    | 'succeeded'
    | 'failed';

  @Column({ default: 0 }) attempts: number;

  @Column('timestamptz', { name: 'next_attempt_at', default: () => 'now()' })
  nextAttemptAt: Date;

  @Column('text', { name: 'last_error_code', nullable: true })
  lastErrorCode: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

import { MigrationInterface, QueryRunner } from 'typeorm';

export class UpdateUserProfile1798451405643 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
        CREATE TABLE "email_change_challenges" (
            "id" uuid NOT NULL,
            "user_id" uuid NOT NULL,
            "new_email" character varying(254) NOT NULL,
            "method" text NOT NULL,
            "secret_hash" bytea NOT NULL,
            "last_sent_at" TIMESTAMP WITH TIME ZONE NOT NULL,
            "attempts" integer NOT NULL DEFAULT '0',
            "consumed_at" TIMESTAMP WITH TIME ZONE,
            "consumed_reason" text,
            "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT "email_change_reason_check" CHECK (
                consumed_reason IN (
                    'confirmed',
                    'replaced',
                    'attempts_exhausted',
                    'email_conflict',
                    'admin_override',
                    'user_inactive'
                )
            ),
            CONSTRAINT "email_change_consumed_check" CHECK (
                (consumed_at IS NULL) = (consumed_reason IS NULL)
            ),
            CONSTRAINT "email_change_hash_check" CHECK (octet_length(secret_hash) = 32),
            CONSTRAINT "email_change_attempts_check" CHECK (
                attempts BETWEEN 0 AND 5
            ),
            CONSTRAINT "email_change_method_check" CHECK (method IN ('otp', 'magic_link')),
            CONSTRAINT "PK_354f82f6c58b2b30185e4555f98" PRIMARY KEY ("id")
        )
    `);
    await queryRunner.query(`
        CREATE UNIQUE INDEX "email_change_pending_user_key" ON "email_change_challenges" ("user_id")
        WHERE consumed_at IS NULL
    `);
    await queryRunner.query(`
        CREATE TABLE "storage_cleanup_jobs" (
            "id" uuid NOT NULL,
            "object_key" text NOT NULL,
            "reason" text NOT NULL,
            "status" text NOT NULL DEFAULT 'queued',
            "attempts" integer NOT NULL DEFAULT '0',
            "next_attempt_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            "last_error_code" text,
            "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT "UQ_d606ba6a22e1977c45a11d60525" UNIQUE ("object_key"),
            CONSTRAINT "storage_cleanup_attempts_check" CHECK (
                attempts BETWEEN 0 AND 5
            ),
            CONSTRAINT "storage_cleanup_status_check" CHECK (status IN ('queued', 'succeeded', 'failed')),
            CONSTRAINT "storage_cleanup_reason_check" CHECK (
                reason IN ('photo_replaced', 'photo_cleared', 'orphan_upload')
            ),
            CONSTRAINT "PK_35072a4f08c8f1d5fb6d2fe197e" PRIMARY KEY ("id")
        )
    `);
    await queryRunner.query(`
        CREATE INDEX "storage_cleanup_due_idx" ON "storage_cleanup_jobs" ("next_attempt_at")
        WHERE status = 'queued'
    `);
    await queryRunner.query(`
        ALTER TABLE "email_change_challenges"
        ADD CONSTRAINT "email_change_user_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }

  async down(queryRunner: QueryRunner) {
    await queryRunner.query('DROP TABLE storage_cleanup_jobs');
    await queryRunner.query('DROP TABLE email_change_challenges');
  }
}

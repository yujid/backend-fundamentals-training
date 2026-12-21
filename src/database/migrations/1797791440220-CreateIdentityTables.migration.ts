import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateIdentityTables1797791440220 implements MigrationInterface {
  name = 'CreateIdentityTables1797791440220';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "users" (
        "id" uuid NOT NULL,
        "email" character varying(254) NOT NULL,
        "password_hash" character varying NOT NULL,
        "status" text NOT NULL,
        CONSTRAINT "users_email_key" UNIQUE ("email"),
        CONSTRAINT "users_status_check" CHECK (status IN ('pending','active','blocked','deleting','deleted')),
        CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(`CREATE TABLE "registration_challenges" (
        "id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "method" text NOT NULL,
        "secret_hash" bytea NOT NULL,
        "attempts" integer NOT NULL DEFAULT '0',
        "last_sent_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "consumed_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "registration_secret_check" CHECK (octet_length(secret_hash) = 32),
        CONSTRAINT "registration_attempts_check" CHECK (attempts BETWEEN 0 AND 5),
        CONSTRAINT "registration_method_check" CHECK (method IN ('otp','magic_link')),
        CONSTRAINT "PK_d6fa191ff3d39187fdd4f889406" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "registration_challenges_user_id_idx" ON "registration_challenges" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "registration_link_idx" ON "registration_challenges" ("secret_hash") WHERE method = 'magic_link'`,
    );
    await queryRunner.query(`CREATE TABLE "login_challenges" (
        "id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "method" text NOT NULL,
        "secret_hash" bytea NOT NULL,
        "attempts" integer NOT NULL DEFAULT '0',
        "last_sent_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "consumed_reason" text,
        CONSTRAINT "login_reason_check" CHECK (consumed_reason IN ('confirmed','replaced','attempts_exhausted','user_inactive')),
        CONSTRAINT "login_secret_check" CHECK (octet_length(secret_hash) = 32),
        CONSTRAINT "login_attempts_check" CHECK (attempts BETWEEN 0 AND 5),
        CONSTRAINT "login_method_check" CHECK (method IN ('otp','magic_link')),
        CONSTRAINT "PK_85b9467d340eb112cb0fa7a0cde" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE INDEX "login_challenges_user_id_idx" ON "login_challenges" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "login_challenges_pending_user_key" ON "login_challenges" ("user_id") WHERE consumed_reason IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "registration_challenges" ADD CONSTRAINT "registration_user_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "login_challenges" ADD CONSTRAINT "login_user_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "login_challenges"');
    await queryRunner.query('DROP TABLE "registration_challenges"');
    await queryRunner.query('DROP TABLE "users"');
  }
}

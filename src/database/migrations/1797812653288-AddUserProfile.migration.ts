import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserProfile1797812653288 implements MigrationInterface {
  async up(queryRunner: QueryRunner) {
    await queryRunner.query(String.raw`
      ALTER TABLE users
        ADD COLUMN display_name text,
        ADD COLUMN photo_key text,
        ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
        ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
        ADD CONSTRAINT users_photo_key_key UNIQUE (photo_key),
        ADD CONSTRAINT users_display_name_check CHECK (
          char_length(display_name) BETWEEN 1 AND 80
          AND display_name !~ U&'[\0001-\001F\007F-\009F]'
        )
    `);
  }

  async down(queryRunner: QueryRunner) {
    await queryRunner.query(`
      ALTER TABLE users
        DROP COLUMN updated_at,
        DROP COLUMN created_at,
        DROP COLUMN photo_key,
        DROP COLUMN display_name
    `);
  }
}

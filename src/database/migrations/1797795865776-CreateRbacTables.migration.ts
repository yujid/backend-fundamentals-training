import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRbacTables1797795865776 implements MigrationInterface {
  name = 'CreateRbacTables1797795865776';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "roles" (
                "id" uuid NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "name" character varying(64) NOT NULL,
                "description" character varying(500),
                CONSTRAINT "UQ_648e3f5447f725579d7d4ffdfb7" UNIQUE ("name"),
                CONSTRAINT "PK_c1433d71a4838793a49dcad46ab" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "permissions" (
                "id" uuid NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "name" character varying(64) NOT NULL,
                "description" character varying(500),
                CONSTRAINT "UQ_48ce552495d14eae9b187bb6716" UNIQUE ("name"),
                CONSTRAINT "PK_920331560282b8bd21bb02290df" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "permission_actions" (
                "id" uuid NOT NULL,
                "permission_id" uuid NOT NULL,
                "name" character varying(64) NOT NULL,
                CONSTRAINT "UQ_8208081272b1be2cc7afe2abc18" UNIQUE ("permission_id", "name"),
                CONSTRAINT "PK_cae6310cc710b5f14dcb78c0766" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "grants" (
                "id" uuid NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "role_id" uuid NOT NULL,
                "permission_id" uuid NOT NULL,
                "all_actions" boolean NOT NULL,
                CONSTRAINT "UQ_65e764f8f457f41ccfe8e6c6cdb" UNIQUE ("role_id", "permission_id"),
                CONSTRAINT "PK_a25f5f89eff8b3277f7969b7094" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_d05abea3378df765d5d0e4bb58" ON "grants" ("permission_id")
        `);
    await queryRunner.query(`
            CREATE TABLE "grant_actions" (
                "grant_id" uuid NOT NULL,
                "permission_action_id" uuid NOT NULL,
                CONSTRAINT "PK_e94f346e9e9169ac6433f2139a6" PRIMARY KEY ("grant_id", "permission_action_id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_254cceacc5f3a85da1eb85781e" ON "grant_actions" ("permission_action_id")
        `);
    await queryRunner.query(`
            CREATE TABLE "user_roles" (
                "user_id" uuid NOT NULL,
                "role_id" uuid NOT NULL,
                CONSTRAINT "PK_23ed6f04fe43066df08379fd034" PRIMARY KEY ("user_id", "role_id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_b23c65e50a758245a33ee35fda" ON "user_roles" ("role_id")
        `);
    await queryRunner.query(`
            CREATE TABLE "rbac_policy_state" (
                "id" smallint NOT NULL,
                "version" bigint NOT NULL DEFAULT '0',
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "CHK_f06e2fc686e47d97a153e796a5" CHECK (id = 1),
                CONSTRAINT "PK_e3d1655eafaa233081c7825dcd0" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "permission_actions"
            ADD CONSTRAINT "FK_f6a0d0a3357be97b66e0d817aeb" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "grants"
            ADD CONSTRAINT "FK_6ad105ae2334a61cb9e149dfd39" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "grants"
            ADD CONSTRAINT "FK_d05abea3378df765d5d0e4bb585" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "grant_actions"
            ADD CONSTRAINT "FK_526285225073d1d4b9d7daa87bb" FOREIGN KEY ("grant_id") REFERENCES "grants"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "grant_actions"
            ADD CONSTRAINT "FK_254cceacc5f3a85da1eb85781e2" FOREIGN KEY ("permission_action_id") REFERENCES "permission_actions"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "user_roles"
            ADD CONSTRAINT "FK_87b8888186ca9769c960e926870" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "user_roles"
            ADD CONSTRAINT "FK_b23c65e50a758245a33ee35fda1" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
        `);
    await queryRunner.query('INSERT INTO rbac_policy_state (id) VALUES (1)');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TABLE grant_actions, user_roles, grants, permission_actions, permissions, roles, rbac_policy_state',
    );
  }
}

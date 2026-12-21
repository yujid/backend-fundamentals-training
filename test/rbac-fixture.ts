import type { DataSource } from 'typeorm';

// Only the columns read by authorization. The production schema belongs to 2.1.3.
export async function createPolicy(db: DataSource) {
  await db.query(`
    CREATE TABLE rbac_policy_state (version bigint NOT NULL);
    CREATE TABLE roles (id integer PRIMARY KEY);
    CREATE TABLE permissions (id integer PRIMARY KEY, name text NOT NULL);
    CREATE TABLE permission_actions (id integer PRIMARY KEY, permission_id integer REFERENCES permissions, name text NOT NULL);
    CREATE TABLE grants (id integer PRIMARY KEY, role_id integer REFERENCES roles, permission_id integer REFERENCES permissions, all_actions boolean NOT NULL);
    CREATE TABLE grant_actions (grant_id integer REFERENCES grants, permission_action_id integer REFERENCES permission_actions);
    CREATE TABLE user_roles (user_id uuid REFERENCES users ON DELETE CASCADE, role_id integer REFERENCES roles);

    INSERT INTO rbac_policy_state VALUES (1);
    INSERT INTO roles VALUES (1), (2);
    INSERT INTO permissions VALUES (1, 'users');
    INSERT INTO permission_actions VALUES (1, 1, 'read'), (2, 1, 'delete');
    INSERT INTO grants VALUES (1, 1, 1, false), (2, 2, 1, true);
    INSERT INTO grant_actions VALUES (1, 1);
  `);
}

export async function assignRole(
  db: DataSource,
  userId: string,
  roleId: number,
) {
  await db.transaction(async (manager) => {
    await manager.query('INSERT INTO user_roles VALUES ($1,$2)', [
      userId,
      roleId,
    ]);

    await manager.query('UPDATE rbac_policy_state SET version=version+1');
  });
}

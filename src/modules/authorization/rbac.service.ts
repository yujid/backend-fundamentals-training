import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ApiError } from '@/core/http/api-error';

type Snapshot = { version: string; rights: Map<string, Set<string>> };

type GrantRow = {
  version: string;
  user_id: string | null;
  permission: string | null;
  action: string | null;
};

export class PolicyUnavailable extends ApiError {
  constructor(readonly dependency: 'rbac_version' | 'rbac_snapshot') {
    super(503, 'authorization_unavailable');
  }
}

@Injectable()
export class RbacService implements OnModuleInit {
  private readonly logger = new Logger(RbacService.name);
  private snapshot?: Snapshot;

  constructor(private readonly db: DataSource) {}

  async onModuleInit() {
    try {
      await this.current();
    } catch (error) {
      this.logger.error({
        event: 'authorization_startup',
        dependency:
          error instanceof PolicyUnavailable
            ? error.dependency
            : 'rbac_snapshot',
      });
    }
  }

  async authorize(userId: string, permission: string, action: string) {
    const { version, rights } = await this.current();

    return {
      version,
      allowed: rights.get(userId)?.has(`${permission}@${action}`) ?? false,
    };
  }

  async checkReadiness() {
    await this.current();
  }

  private async current(): Promise<Snapshot> {
    let version: string;

    try {
      const rows = await this.db.query<{ version: string }[]>(
        'SELECT version::text FROM rbac_policy_state',
      );

      if (rows.length !== 1 || !/^\d+$/.test(rows[0].version))
        throw new Error('Invalid policy version');

      version = rows[0].version;
    } catch {
      throw new PolicyUnavailable('rbac_version');
    }

    if (this.snapshot?.version === version) return this.snapshot;

    const previous = this.snapshot;

    try {
      const snapshot = await this.loadSnapshot();

      if (
        BigInt(snapshot.version) < BigInt(version) ||
        (previous && BigInt(snapshot.version) < BigInt(previous.version))
      ) {
        throw new Error('Policy version decreased');
      }

      // A slower concurrent reload must not replace a more recent policy.
      if (
        !this.snapshot ||
        BigInt(snapshot.version) > BigInt(this.snapshot.version)
      )
        this.snapshot = snapshot;

      return this.snapshot;
    } catch {
      throw new PolicyUnavailable('rbac_snapshot');
    }
  }

  private async loadSnapshot(): Promise<Snapshot> {
    // One PostgreSQL statement reads the version and all effective grants consistently.
    const rows = await this.db.query<GrantRow[]>(`
      SELECT s.version::text, rights.*
      FROM rbac_policy_state s
      LEFT JOIN (
        SELECT ur.user_id, p.name AS permission, a.name AS action
        FROM user_roles ur
        JOIN roles r ON r.id = ur.role_id
        JOIN grants g ON g.role_id = r.id
        JOIN permissions p ON p.id = g.permission_id
        JOIN permission_actions a ON a.permission_id = p.id
        WHERE g.all_actions OR EXISTS (
          SELECT 1 FROM grant_actions ga
          WHERE ga.grant_id = g.id AND ga.permission_action_id = a.id
        )
      ) rights ON true
    `);

    const version = rows[0]?.version;

    if (!version || !/^\d+$/.test(version))
      throw new Error('Missing policy version');

    const rights = new Map<string, Set<string>>();

    for (const row of rows) {
      if (row.version !== version)
        throw new Error('Inconsistent policy version');

      if (row.user_id === null) continue;
      if (!row.permission || !row.action) throw new Error('Invalid grant');

      const actions = rights.get(row.user_id) ?? new Set<string>();
      actions.add(`${row.permission}@${row.action}`);
      rights.set(row.user_id, actions);
    }

    return { version, rights };
  }
}

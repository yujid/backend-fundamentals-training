import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../users/user.entity';

abstract class PolicyRecord {
  @PrimaryColumn('uuid') id: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

abstract class NamedRecord extends PolicyRecord {
  @Column({ length: 64, unique: true }) name: string;

  @Column('varchar', { length: 500, nullable: true }) description:
    | string
    | null;
}

@Entity('roles')
export class Role extends NamedRecord {}

@Entity('permissions')
export class Permission extends NamedRecord {}

@Entity('permission_actions')
@Unique(['permissionId', 'name'])
export class PermissionAction {
  @PrimaryColumn('uuid') id: string;

  @ForeignKey(() => Permission, { onDelete: 'CASCADE' })
  @Column('uuid', { name: 'permission_id' })
  permissionId: string;

  @Column({ length: 64 }) name: string;
}

@Entity('grants')
@Unique(['roleId', 'permissionId'])
export class Grant extends PolicyRecord {
  @ForeignKey(() => Role)
  @Column('uuid', { name: 'role_id' })
  roleId: string;

  @Index()
  @ForeignKey(() => Permission)
  @Column('uuid', { name: 'permission_id' })
  permissionId: string;

  @Column({ name: 'all_actions' }) allActions: boolean;
}

@Entity('grant_actions')
export class GrantAction {
  @ForeignKey(() => Grant, { onDelete: 'CASCADE' })
  @PrimaryColumn('uuid', { name: 'grant_id' })
  grantId: string;

  @Index()
  @ForeignKey(() => PermissionAction)
  @PrimaryColumn('uuid', { name: 'permission_action_id' })
  permissionActionId: string;
}

@Entity('user_roles')
export class UserRole {
  @ForeignKey(() => User, { onDelete: 'CASCADE' })
  @PrimaryColumn('uuid', { name: 'user_id' })
  userId: string;

  @Index()
  @ForeignKey(() => Role)
  @PrimaryColumn('uuid', { name: 'role_id' })
  roleId: string;
}

@Entity('rbac_policy_state')
@Check('id = 1')
export class PolicyState {
  @PrimaryColumn('smallint') id: number;

  @Column('bigint', { default: 0 }) version: string;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

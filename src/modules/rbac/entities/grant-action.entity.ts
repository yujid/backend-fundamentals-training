import { Entity, ForeignKey, Index, PrimaryColumn } from 'typeorm';
import { Grant } from './grant.entity';
import { PermissionAction } from './permission-action.entity';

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

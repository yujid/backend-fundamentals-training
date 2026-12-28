import { Entity, Column, ForeignKey, PrimaryColumn, Unique } from 'typeorm';
import { Permission } from './permission.entity';

@Entity('permission_actions')
@Unique(['permissionId', 'name'])
export class PermissionAction {
  @PrimaryColumn('uuid') id: string;

  @ForeignKey(() => Permission, { onDelete: 'CASCADE' })
  @Column('uuid', { name: 'permission_id' })
  permissionId: string;

  @Column({ length: 64 }) name: string;
}

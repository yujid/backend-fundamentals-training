import { Entity, Column, ForeignKey, Index, Unique } from 'typeorm';
import { Permission } from './permission.entity';
import { PolicyRecord } from './policy-record';
import { Role } from './role.entity';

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

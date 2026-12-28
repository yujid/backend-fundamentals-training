import {
  Entity,
  Check,
  Column,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('rbac_policy_state')
@Check('id = 1')
export class PolicyState {
  @PrimaryColumn('smallint') id: number;

  @Column('bigint', { default: 0 }) version: string;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

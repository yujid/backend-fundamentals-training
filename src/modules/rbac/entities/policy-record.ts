import {
  Column,
  CreateDateColumn,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

export abstract class PolicyRecord {
  @PrimaryColumn('uuid') id: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

export abstract class NamedRecord extends PolicyRecord {
  @Column({ length: 64, unique: true }) name: string;

  @Column('varchar', { length: 500, nullable: true }) description:
    | string
    | null;
}

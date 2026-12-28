import { Entity } from 'typeorm';
import { NamedRecord } from './policy-record';

@Entity('permissions')
export class Permission extends NamedRecord {}

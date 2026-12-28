import { Entity } from 'typeorm';
import { NamedRecord } from './policy-record';

@Entity('roles')
export class Role extends NamedRecord {}

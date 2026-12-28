import { createPermissionDecorator } from '@/core/http/decorators/access.decorator';

export const UserAction = createPermissionDecorator<
  'read' | 'update' | 'delete' | 'list'
>('users');

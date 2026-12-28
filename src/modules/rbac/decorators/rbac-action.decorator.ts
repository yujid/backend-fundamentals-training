import { createPermissionDecorator } from '@/core/http/decorators/access.decorator';

export const RbacAction = createPermissionDecorator<'manage'>('rbac');

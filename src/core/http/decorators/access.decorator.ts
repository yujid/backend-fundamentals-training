import { RouteConfig } from '@nestjs/platform-fastify';
import { ApiCookieAuth, ApiHeader } from '@nestjs/swagger';
import type { FastifyContextConfig, FastifyRequest } from 'fastify';
import type { AccessRule } from '../access-rule';
import { ApiErrors } from './api-responses.decorator';

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: AccessRule;
    rbac?: 'role' | 'permission' | 'grant' | 'user';
    auth?: 'login' | 'confirm' | 'resend' | 'refresh' | 'logout';
    registration?: 'register' | 'confirm' | 'resend';
  }

  interface FastifyRequest {
    userId?: string;
    policyVersion?: string;
    rbacEntityId?: string;
    checkedAction?: string;
    targetUserId?: string;
    profileFields?: string[];
    photoError?: 'object_missing' | 'storage_unavailable';
  }
}

export type AuthenticatedRequest = FastifyRequest & { userId: string };

type RouteAccess = AccessRule &
  Pick<FastifyContextConfig, 'auth' | 'registration' | 'rbac'>;

export function Access({
  auth,
  registration,
  rbac,
  ...rule
}: RouteAccess): MethodDecorator {
  const access = {
    ...rule,
    permission: rule.permission?.trim().toLowerCase(),
    action: rule.action?.trim().toLowerCase(),
    foreign: rule.foreign?.trim().toLowerCase(),
    receipt: rule.receipt?.toLowerCase(),
  };

  return (target, key, descriptor) => {
    const config = RouteConfig({
      auth,
      registration,
      rbac,
      access,
    });

    // Multiple declarations on one method must not silently overwrite each other.
    if (Reflect.hasMetadata(config.KEY, descriptor.value as object)) {
      RouteConfig({})(target, key, descriptor);
      return;
    }

    config(target, key, descriptor);

    if (rule.type === 'receipt' && rule.receipt)
      ApiHeader({
        name: rule.receipt,
        required: rule.permission === undefined,
      })(target, key, descriptor);

    if (rule.permission) {
      ApiCookieAuth('access_token')(target, key, descriptor);
      ApiErrors(401, 403, 503)(target, key, descriptor);
    }
  };
}

export function createPermissionDecorator<Action extends string>(
  permission: string,
) {
  return function <A extends Action>(
    action: A,
    options: {
      foreign?: `${A}_any`;
      entity?: FastifyContextConfig['rbac'];
    } = {},
  ) {
    return Access({
      type: 'permission',
      permission,
      action,
      foreign: options.foreign,
      rbac: options.entity,
    });
  };
}

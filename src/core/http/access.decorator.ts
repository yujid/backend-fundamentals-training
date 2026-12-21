import { RouteConfig } from '@nestjs/platform-fastify';
import { ApiCookieAuth, ApiHeader } from '@nestjs/swagger';
import type { FastifyContextConfig, FastifyRequest } from 'fastify';
import { ApiErrors } from './api-responses';

export interface AccessRule {
  public?: true;
  permission?: string;
  action?: string;
  receipt?: string;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: AccessRule;
    profileRead?: boolean;
    rbac?: 'role' | 'permission' | 'grant' | 'user';
    auth?: 'login' | 'confirm' | 'resend' | 'refresh' | 'logout';
    registration?: 'register' | 'confirm' | 'resend';
  }

  interface FastifyRequest {
    userId?: string;
    policyVersion?: string;
    rbacEntityId?: string;
    checkedAction?: string;
    profileTargetId?: string;
    photoError?: 'object_missing' | 'storage_unavailable';
  }
}

export type AuthenticatedRequest = FastifyRequest & { userId: string };

export const accessNamePattern = /^[a-z][a-z0-9._-]{0,63}$/;

export function validRule(rule?: AccessRule): boolean {
  if (!rule) return false;

  const { permission, action, receipt } = rule;

  if (rule.public === true)
    return (
      permission === undefined && action === undefined && receipt === undefined
    );

  if (rule.public !== undefined) return false;
  if (receipt !== undefined && !/^[a-z][a-z0-9-]*$/i.test(receipt))
    return false;

  if (permission === undefined && action === undefined) return !!receipt;

  return (
    !!permission &&
    !!action &&
    accessNamePattern.test(permission) &&
    accessNamePattern.test(action)
  );
}

type RouteAccess = AccessRule &
  Pick<FastifyContextConfig, 'auth' | 'registration' | 'rbac' | 'profileRead'>;

export function Access({
  auth,
  registration,
  rbac,
  profileRead,
  ...rule
}: RouteAccess): MethodDecorator {
  const access = {
    ...rule,
    permission: rule.permission?.trim().toLowerCase(),
    action: rule.action?.trim().toLowerCase(),
    receipt: rule.receipt?.toLowerCase(),
  };

  return (target, key, descriptor) => {
    const config = RouteConfig({
      auth,
      registration,
      rbac,
      profileRead,
      access,
    });

    // Multiple declarations on one method must not silently overwrite each other.
    if (Reflect.hasMetadata(config.KEY, descriptor.value as object)) {
      RouteConfig({ access: {} })(target, key, descriptor);
      return;
    }

    config(target, key, descriptor);

    if (rule.receipt)
      ApiHeader({ name: rule.receipt, required: !rule.permission })(
        target,
        key,
        descriptor,
      );

    if (rule.permission) {
      ApiCookieAuth('access_token')(target, key, descriptor);
      ApiErrors(401, 403, 503)(target, key, descriptor);
    }
  };
}

export interface AccessRule {
  type: 'public' | 'permission' | 'receipt';
  permission?: string;
  action?: string;
  foreign?: string;
  receipt?: string;
}

type RuleValidator = (rule: AccessRule, route: string) => boolean;

export const accessNamePattern = /^[a-z][a-z0-9._-]{0,63}$/;

export const userIdPattern = /^[A-Za-z0-9_-]{1,128}$/;

const receiptPattern = /^[a-z][a-z0-9-]*$/i;

const validators: Record<AccessRule['type'], RuleValidator> = {
  public: (rule) => hasNoPermission(rule) && rule.receipt === undefined,

  permission: (rule, route) =>
    rule.receipt === undefined && isValidPermission(rule, route),

  receipt: (rule, route) => {
    if (typeof rule.receipt !== 'string' || !receiptPattern.test(rule.receipt))
      return false;

    return hasNoPermission(rule) || isValidPermission(rule, route);
  },
};

export function isValidRule(
  rule: AccessRule | undefined,
  route: string,
): rule is AccessRule {
  if (typeof rule?.type !== 'string' || !Object.hasOwn(validators, rule.type))
    return false;

  return validators[rule.type](rule, route);
}

function hasNoPermission({ permission, action, foreign }: AccessRule) {
  return (
    permission === undefined && action === undefined && foreign === undefined
  );
}

function isValidPermission(rule: AccessRule, route: string) {
  const { permission, action, foreign } = rule;

  if (!isAccessName(permission) || !isAccessName(action)) return false;

  return (
    foreign === undefined ||
    (isAccessName(foreign) && route.split('/').includes(':userId'))
  );
}

function isAccessName(value?: string) {
  return typeof value === 'string' && accessNamePattern.test(value);
}

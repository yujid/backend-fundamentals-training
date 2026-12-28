import { isValidRule, type AccessRule } from './access-rule';

const receipt = 'deletion-receipt';

it.each([{ type: 'unknown' }, { type: 'toString' }, { type: ['public'] }])(
  'rejects invalid lookup keys %j',
  (rule) => {
    expect(isValidRule(rule as AccessRule, '/users')).toBe(false);
  },
);

it.each<AccessRule>([
  { type: 'public', receipt },
  { type: 'permission', permission: 'users' },
  { type: 'permission', permission: 'users', action: 'delete', receipt },
  { type: 'receipt' },
  { type: 'receipt', receipt: 'invalid header' },
  { type: 'receipt', receipt, permission: 'users' },
  { type: 'receipt', receipt, action: 'delete' },
  { type: 'receipt', receipt, foreign: 'delete_any' },
])('rejects incomplete or conflicting access rules: %j', (rule) => {
  expect(isValidRule(rule, '/users/:userId')).toBe(false);
});

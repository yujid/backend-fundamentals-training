import { Test } from '@nestjs/testing';
import { ConfigService } from '@/core/config/config.service';
import { AuthorizationService } from '@/modules/auth/authorization/services/authorization.service';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

jest.mock(
  '@/modules/auth/authorization/services/authorization.service',
  () => ({
    AuthorizationService: class {},
  }),
);

it.each([true, false])('respects HEALTH_CHECK_ENABLED=%s', async (enabled) => {
  const health = { checkHealth: jest.fn(), getEmptyResponse: jest.fn() };
  const module = await Test.createTestingModule({
    controllers: [HealthController],
    providers: [
      { provide: AuthorizationService, useValue: {} },
      { provide: HealthService, useValue: health },
      { provide: ConfigService, useValue: { get: () => enabled } },
    ],
  }).compile();
  await module.get(HealthController).check();
  expect(health.checkHealth).toHaveBeenCalledTimes(enabled ? 1 : 0);
  expect(health.getEmptyResponse).toHaveBeenCalledTimes(enabled ? 0 : 1);
});

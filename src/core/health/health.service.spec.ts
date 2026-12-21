import { Test } from '@nestjs/testing';
import { TerminusModule } from '@nestjs/terminus';
import { DataSource } from 'typeorm';
import { HealthService } from './health.service';

it('skips the database probe when health checks are disabled', async () => {
  const query = jest.fn();
  const module = await Test.createTestingModule({
    imports: [TerminusModule],
    providers: [HealthService, { provide: DataSource, useValue: { query } }],
  }).compile();
  expect(module.get(HealthService).getEmptyResponse()).toEqual({
    status: 'ok',
    details: {},
  });
  expect(query).not.toHaveBeenCalled();
});

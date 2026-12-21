# Health Module

Docker uses `GET /health` to check the running API. The separate `GET /health/ready` probe checks the identity tables, route declarations, audit availability and current RBAC policy. It returns 503 until the first RBAC bootstrap succeeds or whenever the current policy cannot be loaded. See the project README for the initial administrator setup.

## Enable / Disable

The database check for `GET /health` is controlled by the `HEALTH_CHECK_ENABLED` environment variable:

| Value   | Behavior                                         |
| ------- | ------------------------------------------------ |
| `true`  | Checks access to the three identity tables in PostgreSQL |
| `false` | Returns a static response |

Add to your `.env` file:

```env
HEALTH_CHECK_ENABLED=true
```

The sample environment enables the check. When disabled, the endpoint still responds but skips all health indicators and returns `{ status: 'ok', details: {} }`.

## Adding New Health Checks

To add custom health indicators, modify `health.service.ts`:

```typescript
import { Injectable } from '@nestjs/common';
import {
  HealthCheckService,
  HttpHealthIndicator,
  MemoryHealthIndicator,
} from '@nestjs/terminus';

@Injectable()
export class HealthService {
  constructor(
    private readonly healthCheckService: HealthCheckService,
    private readonly http: HttpHealthIndicator,
    private readonly memory: MemoryHealthIndicator,
  ) {}

  checkHealth() {
    return this.healthCheckService.check([
      // Check external service
      () => this.http.pingCheck('api', 'https://api.example.com'),
      // Check memory heap
      () => this.memory.checkHeap('memory_heap', 150 * 1024 * 1024),
    ]);
  }
}
```

For the full list of available health indicators and custom indicator creation, see the official NestJS documentation:
**[https://docs.nestjs.com/recipes/terminus](https://docs.nestjs.com/recipes/terminus)**

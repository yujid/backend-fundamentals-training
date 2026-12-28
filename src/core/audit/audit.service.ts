import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  healthy = true;

  event(event: string, result: string, context: { requestId: string }) {
    this.write({ event, result, ...context });
  }

  write(entry: Record<string, unknown>) {
    try {
      this.logger.log(entry);
      this.healthy = true;
    } catch {
      this.healthy = false;
      console.error(JSON.stringify({ ...entry, auditDelivery: 'failed' }));
    }
  }
}

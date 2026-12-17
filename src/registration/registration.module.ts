import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { parseJsonBody } from '../common/json-body.middleware.js';
import { DatabaseModule } from '../database/database.module.js';
import { SmtpModule } from '../mail/smtp.module.js';
import { auditRegistration } from './registration-audit.middleware.js';
import { RegistrationController } from './registration.controller.js';
import { RegistrationService } from './registration.service.js';

@Module({
  imports: [DatabaseModule, SmtpModule],
  controllers: [RegistrationController],
  providers: [RegistrationService],
})
export class RegistrationModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(auditRegistration, parseJsonBody).forRoutes(RegistrationController);
  }
}

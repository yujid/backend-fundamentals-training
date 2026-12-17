import { Controller, Get, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { appConfig } from './config.js';
import { DatabaseModule, DatabaseService } from './database.js';
import { RegistrationModule } from './registration/registration.module.js';

@ApiExcludeController()
@Controller()
class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Get('health')
  async health() {
    await this.database.client.user.findFirst({ select: { id: true } });
    return { status: 'ok' };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [appConfig] }),
    DatabaseModule,
    RegistrationModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}

import { Inject, Injectable, Module, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { PrismaLibSql } from '@prisma/adapter-libsql';
import { appConfig, type AppConfig } from './config.js';
import { PrismaClient } from './generated/prisma/client.js';

@Injectable()
export class DatabaseService implements OnModuleInit, OnApplicationShutdown {
  readonly client: PrismaClient;

  constructor(@Inject(appConfig.KEY) config: AppConfig) {
    const adapter = new PrismaLibSql({ url: config.databaseUrl, timeout: 5000 });
    this.client = new PrismaClient({ adapter });
  }

  async onModuleInit() {
    await this.client.$connect();
    await this.client.$queryRaw`PRAGMA journal_mode = WAL`;
  }

  async onApplicationShutdown() {
    await this.client.$disconnect();
  }
}

@Module({ providers: [DatabaseService], exports: [DatabaseService] })
export class DatabaseModule {}

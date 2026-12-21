import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  addTransactionalDataSource,
  deleteDataSourceByName,
} from 'typeorm-transactional';

import { ConfigModule } from '@/core/config/config.module';
import { ConfigService } from '@/core/config/config.service';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',

        host: config.get('POSTGRES_HOST'),
        port: config.get('POSTGRES_PORT'),
        username: config.get('POSTGRES_USER'),
        password: config.get('POSTGRES_PASSWORD'),
        database: config.get('POSTGRES_DB'),

        entities: [__dirname + '/../../**/*.entity{.ts,.js}'],
        autoLoadEntities: true,

        migrationsTableName: 'migrations',
        migrations: [__dirname + '/../../database/migrations/*{.ts,.js}'],
        migrationsRun: config.get('POSTGRES_MIGRATIONS_RUN'),

        synchronize: config.get('POSTGRES_SYNCHRONIZE'),
        logging: config.get('POSTGRES_LOGGING')
          ? ['schema', 'migration', 'warn']
          : false,
      }),
      dataSourceFactory(options) {
        if (!options) {
          throw new Error('Invalid options passed');
        }

        deleteDataSourceByName('default');

        return Promise.resolve(
          addTransactionalDataSource(new DataSource(options)),
        );
      },
    }),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}

import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { configureHttpApp } from '@f2/common';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { loadIdentityConfig } from './config.js';

async function bootstrap(): Promise<void> {
  const config = loadIdentityConfig();
  const app = await NestFactory.create(AppModule.forRoot(config), { bufferLogs: true });
  app.useLogger(app.get(Logger));
  configureHttpApp(app);
  await app.listen(config.PORT, '0.0.0.0');
}

void bootstrap();

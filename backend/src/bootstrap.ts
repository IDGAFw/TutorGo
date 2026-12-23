import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/all-exceptions.filter';

export function configureApp(app: INestApplication) {
  app.use(helmet());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new AllExceptionsFilter());
  const origin = process.env.CORS_ORIGIN;
  if (origin) app.enableCors({ origin: origin.split(','), credentials: false });
}

export async function createApp() {
  // rawBody is required to verify provider webhook signatures
  const app = await NestFactory.create(AppModule, { rawBody: true, logger: process.env.NODE_ENV === 'test' ? false : undefined });
  configureApp(app);
  return app;
}

export function buildOpenApi(app: INestApplication) {
  const cfg = new DocumentBuilder().setTitle('TutorGo API').setVersion('0.1.0').addBearerAuth().build();
  return SwaggerModule.createDocument(app, cfg);
}

export function setupSwagger(app: INestApplication) {
  SwaggerModule.setup('docs', app, buildOpenApi(app));
}

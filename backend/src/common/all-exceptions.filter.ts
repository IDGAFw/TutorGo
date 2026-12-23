import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';

/** Never leaks database or stack details to clients (NFR-03, S-02). */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      return res.status(status).json(typeof body === 'string' ? { statusCode: status, message: body } : body);
    }
    // Body-parser errors (malformed JSON, payload too large) carry a status
    const anyEx = exception as any;
    if (anyEx?.status && anyEx.status >= 400 && anyEx.status < 500) {
      return res.status(anyEx.status).json({ statusCode: anyEx.status, message: 'Bad request' });
    }
    this.logger.error(exception instanceof Error ? exception.stack ?? exception.message : String(exception));
    return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: 500,
      message: 'Internal server error',
    });
  }
}

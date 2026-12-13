import {
  type ArgumentsHost,
  BadGatewayException,
  Catch,
  type HttpException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import {
  AiBudgetExceededError,
  AiError,
  AiModelError,
  AiOutputError,
} from '@nestjs/ai';

/** The HTTP answer for a failed AI call, or null for a plain 500. */
export function aiErrorToHttp(error: AiError): HttpException | null {
  if (error instanceof AiModelError || error instanceof AiBudgetExceededError) {
    // The provider failed after its retries (down, rate limited, timed out)
    return new ServiceUnavailableException(
      'The AI service is unavailable right now, please try again shortly',
    );
  }
  if (error instanceof AiOutputError) {
    // The model answered, but not in the shape asked for
    return new BadGatewayException(
      'The AI returned an unusable answer, please try again',
    );
  }
  return null;
}

/** Registered globally (APP_FILTER). Never sends provider error details out. */
@Catch(AiError)
export class AiExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(AiExceptionFilter.name);

  override catch(error: AiError, host: ArgumentsHost): void {
    const http = aiErrorToHttp(error);
    if (http) {
      this.logger.warn(
        `${error.name} answered ${http.getStatus()}: ${error.message}`,
      );
    }
    super.catch(http ?? error, host);
  }
}

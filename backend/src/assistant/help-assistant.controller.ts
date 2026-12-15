import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { AiSettings } from '../ai/ai-settings.js';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { askSchema, type AskInput } from './help-assistant.schemas.js';
import { HelpAssistantService } from './help-assistant.service.js';

/** Open to everyone signed in: it only uses published articles. */
@Controller('assistant')
export class HelpAssistantController {
  constructor(
    private readonly assistant: HelpAssistantService,
    private readonly settings: AiSettings,
  ) {}

  /** Whether AI features are on, so the UI can hide them when they're not. */
  @Get('status')
  status() {
    return { enabled: this.settings.enabled };
  }

  /**
   * Answers a question from the help articles, as it's written: one JSON
   * event per line (NDJSON), the last one `done`. A stream that ends without
   * it was cut off. Each call costs tokens: 20/min per user.
   */
  @Post('ask')
  @HttpCode(HttpStatus.OK)
  // nginx would otherwise collect the answer and send it in one piece
  @Header('X-Accel-Buffering', 'no')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  ask(
    @CurrentUser() user: AuthUser,
    @Body({ schema: askSchema }) body: AskInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    const left = new AbortController();
    res.once('close', () => left.abort());
    return this.assistant.ask(user, body, left.signal);
  }
}

import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  PrismaHealthIndicator,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: PrismaHealthIndicator,
    private readonly prisma: PrismaService,
  ) {}

  /** The process is up. Touches nothing else, so a database outage doesn't get it restarted. */
  @Get()
  check() {
    return { status: 'ok' };
  }

  /**
   * It can serve requests; 503 when it can't. Only Postgres counts: without
   * Redis, tickets still work while live updates and AI triage wait. Anyone
   * can ask, so the reason (hosts, driver errors) only goes to the log.
   */
  @Get('ready')
  @HealthCheck()
  async ready() {
    try {
      await this.health.check([
        () => this.database.pingCheck('database', this.prisma),
      ]);
    } catch {
      throw new ServiceUnavailableException('Not ready');
    }
    return { status: 'ok' };
  }
}

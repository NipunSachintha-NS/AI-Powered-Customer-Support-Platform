import type { INestApplication } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';

export interface RedisIoAdapterOptions {
  redisUrl: string;
  /** The only origin allowed to connect with the polling transport */
  frontendUrl: string;
  /** Prefix of the Redis pub/sub channels. Pub/sub ignores the database number,
   * so dev and test servers on one Redis need different prefixes. */
  channelPrefix: string;
}

/**
 * Socket.IO with the Redis adapter: an event emitted on one server instance
 * reaches clients connected to any other, through Redis pub/sub. With several
 * instances behind a load balancer, clients use the websocket transport only
 * (the frontend does), or the balancer needs sticky sessions for polling.
 */
const logger = new Logger('RedisIoAdapter');

export class RedisIoAdapter extends IoAdapter {
  private readonly pub: Redis;
  private readonly sub: Redis;

  constructor(
    app: INestApplication,
    private readonly options: RedisIoAdapterOptions,
  ) {
    super(app);
    this.pub = new Redis(options.redisUrl, { maxRetriesPerRequest: null });
    this.sub = this.pub.duplicate();
    for (const client of [this.pub, this.sub]) {
      client.on('error', (error: Error) =>
        logger.warn(`Redis (realtime): ${error.message}`),
      );
    }
  }

  override createIOServer(
    port: number | undefined,
    options?: ServerOptions,
  ): Server {
    const server = super.createIOServer(port, {
      ...options,
      cors: { origin: this.options.frontendUrl, credentials: true },
    } as ServerOptions);
    server.adapter(
      createAdapter(this.pub, this.sub, { key: this.options.channelPrefix }),
    );
    return server;
  }

  override async dispose(): Promise<void> {
    await super.dispose();
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
  }
}

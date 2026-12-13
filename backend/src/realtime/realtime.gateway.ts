import { Logger } from '@nestjs/common';
import {
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { authUserSelect } from '../auth/auth.types.js';
import { TokenService } from '../auth/token.service.js';
import { isStaff } from '../common/roles.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  type ClientToServerEvents,
  type InterServerEvents,
  type ServerToClientEvents,
  type SocketData,
  staffRoom,
  userRoom,
} from './realtime.types.js';

export type RealtimeServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;
type RealtimeSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

/** What a refused client sees in connect_error: refresh the token and retry. */
export const UNAUTHORIZED = 'unauthorized';
/** The check itself failed (database down...): retry later, same token. */
export const UNAVAILABLE = 'unavailable';

/** A bad, expired or missing token, or an inactive account. */
class Refused extends Error {}

/**
 * Pushes notifications and "this ticket changed" hints to signed-in users.
 * Served on the API's own port and prefix (/api/socket.io).
 *
 * Clients authenticate with their access token in the handshake (`auth.token`),
 * not a cookie, so another site can't open a socket as the user (no
 * cross-site WebSocket hijacking). The check runs in Socket.IO middleware,
 * before the connection is accepted: Nest guards only cover message handlers,
 * and handleConnection runs too late to refuse anyone.
 */
@WebSocketGateway({ path: '/api/socket.io', serveClient: false })
export class RealtimeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer() server!: RealtimeServer;

  constructor(
    private readonly tokens: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  afterInit(server: RealtimeServer): void {
    server.use((socket, next) => {
      this.authenticate(socket).then(
        () => next(),
        (error: unknown) => {
          // Only a refusal sends the client to refresh its session: doing
          // that for an outage would rotate refresh tokens in a loop
          if (error instanceof Refused) return next(new Error(UNAUTHORIZED));
          this.logger.error('Socket authentication failed', error);
          next(new Error(UNAVAILABLE));
        },
      );
    });
  }

  /** Same rules as the HTTP guard: a valid token and an active account. */
  private async authenticate(socket: RealtimeSocket): Promise<void> {
    const token: unknown = socket.handshake.auth['token'];
    if (typeof token !== 'string' || token.length === 0) {
      throw new Refused('Missing token');
    }
    const { userId, expiresAt } = await this.tokens
      .verifyAccessToken(token)
      .catch(() => {
        throw new Refused('Invalid token');
      });
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: authUserSelect,
    });
    if (!user?.isActive) throw new Refused('Account is not active');

    const { isActive: _isActive, ...authUser } = user;
    socket.data.user = authUser;
    socket.data.expiresAt = expiresAt;
  }

  async handleConnection(socket: RealtimeSocket): Promise<void> {
    const { user, expiresAt } = socket.data;
    // A socket lives no longer than the token that opened it. The client
    // reconnects with a fresh token, and is checked again (deactivated? new role?)
    socket.data.expiryTimer = setTimeout(
      () => socket.disconnect(true),
      Math.max(0, expiresAt - Date.now()),
    );
    const rooms = [userRoom(user.id)];
    if (isStaff(user.role)) rooms.push(staffRoom(user.organizationId));
    await socket.join(rooms);
    this.logger.debug(`${user.email} connected (${socket.id})`);
  }

  handleDisconnect(socket: RealtimeSocket): void {
    clearTimeout(socket.data.expiryTimer);
  }
}

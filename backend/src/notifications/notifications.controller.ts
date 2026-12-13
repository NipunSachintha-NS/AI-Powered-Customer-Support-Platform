import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import {
  listNotificationsQuerySchema,
  markReadSchema,
  type ListNotificationsQuery,
  type MarkReadInput,
} from './notifications.schemas.js';
import { NotificationsService } from './notifications.service.js';

/** Everyone has their own notifications, customers included. */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: listNotificationsQuerySchema })
    query: ListNotificationsQuery,
  ) {
    return this.notifications.list(user, query);
  }

  @Get('unread-count')
  unreadCount(@CurrentUser() user: AuthUser) {
    return this.notifications.unreadCount(user);
  }

  @Post('read')
  @HttpCode(200)
  markRead(
    @CurrentUser() user: AuthUser,
    @Body({ schema: markReadSchema }) body: MarkReadInput,
  ) {
    return this.notifications.markRead(user, body);
  }
}

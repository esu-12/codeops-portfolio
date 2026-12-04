
import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
  Delete,
  Patch,
  BadRequestException,
  UploadedFile,
} from '@nestjs/common';
import type { Request } from 'express';

import { Public } from '../auth/decorators/public.decorator.js';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard.js';
import { ApiKeyGuard } from '../common/guards/api-key.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { TimingInterceptor } from '../common/interceptors/timing.interceptor.js';

import { PermissionsGuard } from '../permissions/permissions.guard.js';
import { RequirePermissions } from '../permissions/permissions.decorator.js';
import { Permission } from '../permissions/permission.enum.js';

import { UserRole } from '../users/types/user-role.enum.js';
import { CreateEventDto } from './dto/create-event.dto.js';
import { EventsService } from './events.service.js';
import type { FindEventsQuery } from './events.service.js';

import { UpdateEventDto } from './dto/update-event.dto.js';
import { PublishEventDto } from './dto/publish-event.dto.js';
import { CreateSessionDto } from './dto/create-session.dto.js';
import { UpdateSessionDto } from './dto/update-session.dto.js';

import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Express } from 'express';

interface AuthenticatedRequest extends Request {
  user: {
    id: string;
    email: string;
    role: UserRole;
    mustChangePassword: boolean;
  };
}

type OptionalAuthenticatedRequest = Omit<Request, 'user'> & {
  user?: AuthenticatedRequest['user'];
};

@UseInterceptors(TimingInterceptor)
@Controller('events')
export class EventsController {
  constructor(
    private readonly eventsService: EventsService,
  ) {}

  // Public event listing with optional authentication.
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get()
  findAll(
    @Query() query: Omit<FindEventsQuery, 'page' | 'limit'>,
    @Query('page', new ParseIntPipe({ optional: true })) page?: number,
    @Query('limit', new ParseIntPipe({ optional: true })) limit?: number,
    @Req() request?: OptionalAuthenticatedRequest,
  ) {
    return this.eventsService.findAll(
      {
        ...query,
        page: page?.toString(),
        limit: limit?.toString(),
      },
      request?.user ?? null,
    );
  }

  // Upcoming events with optional authentication.
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get('upcoming')
  findUpcoming(@Req() request: OptionalAuthenticatedRequest) {
    return this.eventsService.findUpcoming(request.user ?? null);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id/sessions/:sessionId')
  findOneSession(
    @Param('id') id: string,
    @Param('sessionId') sessionId: string,
    @Req() request: OptionalAuthenticatedRequest,
  ) {
    return this.eventsService.findVisibleSession(
      id,
      sessionId,
      request.user ?? null,
    );
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id/sessions')
  findSessions(
    @Param('id') id: string,
    @Req() request: OptionalAuthenticatedRequest,
  ) {
    return this.eventsService.findVisibleSessions(
      id,
      request.user ?? null,
    );
  }

    // Admins and event owners can create sessions.
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(UserRole.ORGANIZER, UserRole.ADMIN)
  @RequirePermissions(Permission.EVENT_CREATE)
  @Post(':id/sessions')
  createSession(
    @Param('id') id: string,
    @Body() body: CreateSessionDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.eventsService.createSessionForUser(
      {
        eventId: id,
        ...body,
      },
      request.user,
    );
  }

  // Admins and event owners can update their sessions.
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(UserRole.ORGANIZER, UserRole.ADMIN)
  @RequirePermissions(Permission.EVENT_UPDATE)
  @Patch(':id/sessions/:sessionId')
  updateSession(
    @Param('id') id: string,
    @Param('sessionId') sessionId: string,
    @Body() body: UpdateSessionDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.eventsService.updateSessionForUser(
      id,
      sessionId,
      body,
      request.user,
    );
  }

  // Admins and event owners can delete their sessions.
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(UserRole.ORGANIZER, UserRole.ADMIN)
  @RequirePermissions(Permission.EVENT_DELETE)
  @Delete(':id/sessions/:sessionId')
  removeSession(
    @Param('id') id: string,
    @Param('sessionId') sessionId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.eventsService.removeSessionForUser(
      id,
      sessionId,
      request.user,
    );
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id')
  findOne(
    @Param('id') id: string,
    @Req() request: OptionalAuthenticatedRequest,
  ) {
    return this.eventsService.findVisibleOne(
      id,
      request.user ?? null,
    );
  }

  // Organizers and admins can create events.
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(UserRole.ORGANIZER, UserRole.ADMIN)
  @RequirePermissions(Permission.EVENT_CREATE)
  @Post()
  create(
    @Body() body: CreateEventDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.eventsService.create(body, request.user.id);
  }

  // Trusted server-to-server event import.
  @UseGuards(ApiKeyGuard)
  @Post('import')
  importEvent(@Body() body: CreateEventDto) {
    return this.eventsService.createImported(body);
  }

  // Organizers can upload posters for their own events; admins can upload any.
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(UserRole.ORGANIZER, UserRole.ADMIN)
  @RequirePermissions(Permission.EVENT_UPDATE)
  @Post(':id/poster')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: 5 * 1024 * 1024,
      },
      fileFilter: (_request, file, callback) => {
        const allowedTypes = ['image/jpeg', 'image/png'];
        callback(null, allowedTypes.includes(file.mimetype));
      },
    }),
  )
  uploadPoster(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!file) {
      throw new BadRequestException(
        'Poster file is required. Only JPEG and PNG images are allowed.',
      );
    }

    return this.eventsService.uploadPosterForUser(
      id,
      file,
      request.user,
    );
  }

  // Organizers can update their own events; admins can update any event.
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(UserRole.ORGANIZER, UserRole.ADMIN)
  @RequirePermissions(Permission.EVENT_UPDATE)
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: UpdateEventDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.eventsService.updateForUser(id, body, request.user);
  }

  // Publishing requires its own permission and ownership check.
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(UserRole.ORGANIZER, UserRole.ADMIN)
  @RequirePermissions(Permission.EVENT_PUBLISH)
  @Patch(':id/publish')
  publish(
    @Param('id') id: string,
    @Body() body: PublishEventDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.eventsService.updateForUser(id, body, request.user);
  }

  // Organizers can delete their own events; admins can delete any event.
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(UserRole.ORGANIZER, UserRole.ADMIN)
  @RequirePermissions(Permission.EVENT_DELETE)
  @Delete(':id')
  remove(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.eventsService.removeForUser(id, request.user);
  }
}

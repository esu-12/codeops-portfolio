import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';

import { Event } from './types/event.interface.js';
import { Session } from './types/session.interface.js';

import { events } from './data/events.seed.js';
import { sessions } from './data/sessions.seed.js';
import { UserRole } from '../users/types/user-role.enum.js';
import { EventOwnershipPolicy } from '../policies/event-ownership.policy.js';
import type { PolicyUser } from '../policies/event-ownership.policy.js';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join, extname } from 'node:path';
import type { Express } from 'express';

export interface FindEventsQuery {
  category?: string;
  location?: string;
  isPublished?: string;
  sortBy?: string;
  order?: string;
  page?: string;
  limit?: string;
}

interface EventViewer {
  id: string;
  role: UserRole;
  mustChangePassword: boolean;
}

@Injectable()
export class EventsService {
  constructor(
    private readonly eventOwnershipPolicy: EventOwnershipPolicy,
  ) {}

  // Return all events with filtering, sorting and pagination
findAll(
  query: FindEventsQuery,
  user: EventViewer | null = null,
) {
  let result = events.filter((event) => {
    // Admins can see every event.
    if (user?.role === UserRole.ADMIN) {
      return true;
    }

    // Organizers who changed their temporary password
    // can see their own drafts and all published events.
    if (
      user?.role === UserRole.ORGANIZER &&
      !user.mustChangePassword
    ) {
      return event.isPublished || event.createdBy === user.id;
    }

    // Public visitors and students see published events only.
    return event.isPublished;
  });

    // 1. Filter by category
    if (query.category) {
      result = result.filter(
        (event) =>
          (event.category ?? '').toLowerCase() ===
          query.category!.toLowerCase(),
      );
    }

    // 2. Filter by location
    if (query.location) {
      result = result.filter((event) =>
        (event.location ?? '')
          .toLowerCase()
          .includes(query.location!.toLowerCase()),
      );
    }

    // 3. Filter by publication status
    if (query.isPublished !== undefined) {
      if (!['true', 'false'].includes(query.isPublished)) {
        throw new BadRequestException(
          'isPublished must be true or false',
        );
      }

      const published = query.isPublished === 'true';

      result = result.filter(
        (event) => event.isPublished === published,
      );
    }

    // 4. Validate sorting options
    const sortBy = query.sortBy ?? 'eventDate';
    const order = query.order ?? 'asc';

    if (!['eventDate', 'title'].includes(sortBy)) {
      throw new BadRequestException(
        'sortBy must be eventDate or title',
      );
    }

    if (!['asc', 'desc'].includes(order)) {
      throw new BadRequestException(
        'order must be asc or desc',
      );
    }

    // 5. Sort a copy of the filtered result
    result = [...result].sort((a, b) => {
      const comparison =
        sortBy === 'title'
          ? a.title.localeCompare(b.title)
          : new Date(a.eventDate).getTime() -
            new Date(b.eventDate).getTime();

      return order === 'asc' ? comparison : -comparison;
    });

    // 6. Validate pagination
    const page = query.page === undefined ? 1 : Number(query.page);
    const limit = query.limit === undefined ? 5 : Number(query.limit);

    if (
      !Number.isSafeInteger(page) ||
      !Number.isSafeInteger(limit) ||
      page < 1 ||
      limit < 1
    ) {
      throw new BadRequestException(
        'page and limit must be positive integers',
      );
    }

    // 7. Paginate after filtering and sorting
    const total = result.length;
    const offset = (page - 1) * limit;

    const items = result.slice(offset, offset + limit);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  // Return upcoming events visible to the current user.
  findUpcoming(user: EventViewer | null = null) {
    const today = new Date();

    return events.filter(
      (event) =>
        this.canViewEvent(event, user) &&
        new Date(event.eventDate) >= today,
    );
  }

  // Find one event by ID
  findOne(id: string): Event {
    const event = events.find((item) => item.id === id);

    if (!event) {
      throw new NotFoundException(`Event with ID ${id} not found`);
    }

    return event;
  }

    // Check whether a user can view an event.
  private canViewEvent(
    event: Event,
    user: EventViewer | null,
  ): boolean {
    if (user?.role === UserRole.ADMIN) {
      return true;
    }

    if (
      user?.role === UserRole.ORGANIZER &&
      !user.mustChangePassword
    ) {
      return event.isPublished || event.createdBy === user.id;
    }

    return event.isPublished;
  }

  // Find an event only if the current user can view it.
  findVisibleOne(
    id: string,
    user: EventViewer | null = null,
  ): Event {
    const event = this.findOne(id);

    if (!this.canViewEvent(event, user)) {
      throw new NotFoundException(`Event with ID ${id} not found`);
    }

    return event;
  }

  // Find sessions only for events the user can view.
  findVisibleSessions(
    eventId: string,
    user: EventViewer | null = null,
  ): Session[] {
    this.findVisibleOne(eventId, user);

    return sessions.filter(
      (session) => session.eventId === eventId,
    );
  }

  // Find one session only if its event is visible.
  findVisibleSession(
    eventId: string,
    sessionId: string,
    user: EventViewer | null = null,
  ): Session {
    this.findVisibleOne(eventId, user);

    const session = sessions.find(
      (item) =>
        item.id === sessionId && item.eventId === eventId,
    );

    if (!session) {
      throw new NotFoundException(
        `Session ${sessionId} not found for event ${eventId}`,
      );
    }

    return session;
  }

  // Find all sessions belonging to an event
  findSessions(eventId: string): Session[] {
    this.findOne(eventId);

    return sessions.filter(
      (session) => session.eventId === eventId,
    );
  }

  // Find one session belonging to a specific event
  findOneSession(eventId: string, sessionId: string): Session {
    this.findOne(eventId);

    const session = sessions.find(
      (item) =>
        item.id === sessionId && item.eventId === eventId,
    );

    if (!session) {
      throw new NotFoundException(
        `Session ${sessionId} not found for event ${eventId}`,
      );
    }

    return session;
  }

    // Create a session for an existing event.
  createSession(data: Omit<Session, 'id'>): Session {
    this.findOne(data.eventId);

    const newSession: Session = {
      id: `ses-${Date.now()}`,
      ...data,
    };

    sessions.push(newSession);

    return newSession;
  }

  // Update an existing session.
  updateSession(
    eventId: string,
    sessionId: string,
    data: Partial<Omit<Session, 'id' | 'eventId'>>,
  ): Session {
    const session = this.findOneSession(eventId, sessionId);

    Object.assign(session, data);

    return session;
  }

  // Delete a session from an event.
  removeSession(eventId: string, sessionId: string): Session {
    const session = this.findOneSession(eventId, sessionId);

    const index = sessions.findIndex(
      (item) => item.id === sessionId && item.eventId === eventId,
    );

    sessions.splice(index, 1);

    return session;
  }

  // Create a new event
  create(
    data: Omit<Event, 'id' | 'createdBy'>,
    userId: string,
  ): Event {
    const newEvent: Event = {
      id: `evt-${Date.now()}`,
      ...data,
      createdBy: userId,
    };

    events.push(newEvent);

    return newEvent;
  }

    // Create an event imported by a trusted API integration.
    createImported(
      data: Omit<Event, 'id' | 'createdBy'>,
    ): Event {
      const newEvent: Event = {
        id: `evt-${Date.now()}`,
        ...data,
      };

      events.push(newEvent);

      return newEvent;
    }

  update(
    id: string,
    data: Partial<Omit<Event, 'id' | 'createdBy'>>,
  ): Event {
    const event = this.findOne(id);

    Object.assign(event, data);

    return event;
  }

  remove(id: string): Event {
    const index = events.findIndex((event) => event.id === id);

    if (index === -1) {
      throw new NotFoundException(`Event with ID ${id} not found`);
    }

    const [deletedEvent] = events.splice(index, 1);

    return deletedEvent;
  }

  // Verify that the authenticated user can manage the parent event.
  private assertCanManageEvent(eventId: string, user: PolicyUser): Event {
    const event = this.findOne(eventId);
    this.eventOwnershipPolicy.assertCanManage(user, event);
    return event;
  }

async uploadPosterForUser(
    id: string,
    file: Express.Multer.File,
    user: PolicyUser,
  ): Promise<Event> {
    // Check ownership before writing the file.
    const event = this.assertCanManageEvent(id, user);

    if (!file || !file.buffer) {
      throw new BadRequestException('Poster file is required');
    }

    const isJpeg =
      file.mimetype === 'image/jpeg' &&
      file.buffer.length >= 3 &&
      file.buffer[0] === 0xff &&
      file.buffer[1] === 0xd8 &&
      file.buffer[2] === 0xff;

    const pngSignature = Buffer.from([
      0x89, 0x50, 0x4e, 0x47,
      0x0d, 0x0a, 0x1a, 0x0a,
    ]);

    const isPng =
      file.mimetype === 'image/png' &&
      file.buffer.length >= 8 &&
      file.buffer.subarray(0, 8).equals(pngSignature);

    if (!isJpeg && !isPng) {
      throw new BadRequestException(
        'File must be a valid JPEG or PNG image',
      );
    }

    if (file.size > 5 * 1024 * 1024) {
      throw new BadRequestException(
        'Poster must be 5 MB or smaller',
      );
    }

    const extension = file.mimetype === 'image/jpeg' ? '.jpg' : '.png';
    const filename = `${randomUUID()}${extension}`;
    const uploadsDirectory = join(process.cwd(), 'uploads');
    const filePath = join(uploadsDirectory, filename);

    await mkdir(uploadsDirectory, { recursive: true });
    await writeFile(filePath, file.buffer);

    const previousPoster = event.posterFile;
    event.posterFile = filename;

    // Remove the replaced poster, if one exists.
    if (previousPoster && previousPoster !== filename) {
      await unlink(join(uploadsDirectory, previousPoster)).catch(() => {
        // Ignore missing or already-removed previous files.
      });
    }

    return event;
  }

  // Authorized event update.
  updateForUser(
    id: string,
    data: Partial<Omit<Event, 'id' | 'createdBy'>>,
    user: PolicyUser,
  ): Event {
    this.assertCanManageEvent(id, user);
    return this.update(id, data);
  }

  // Authorized event deletion.
  removeForUser(id: string, user: PolicyUser): Event {
    this.assertCanManageEvent(id, user);
    return this.remove(id);
  }

  // Authorized session creation.
  createSessionForUser(
    data: Omit<Session, 'id'>,
    user: PolicyUser,
  ): Session {
    this.assertCanManageEvent(data.eventId, user);
    return this.createSession(data);
  }

  // Authorized session update.
  updateSessionForUser(
    eventId: string,
    sessionId: string,
    data: Partial<Omit<Session, 'id' | 'eventId'>>,
    user: PolicyUser,
  ): Session {
    this.assertCanManageEvent(eventId, user);
    return this.updateSession(eventId, sessionId, data);
  }

  // Authorized session deletion.
  removeSessionForUser(
    eventId: string,
    sessionId: string,
    user: PolicyUser,
  ): Session {
    this.assertCanManageEvent(eventId, user);
    return this.removeSession(eventId, sessionId);
  }

}

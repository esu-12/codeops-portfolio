import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Event } from './types/event.interface.js';
import { Session } from './types/session.interface.js';

import { UserRole } from '../users/types/user-role.enum.js';
import { EventOwnershipPolicy } from '../policies/event-ownership.policy.js';
import type { PolicyUser } from '../policies/event-ownership.policy.js';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { Express } from 'express';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EventEntity } from './entities/event.entity.js';
import { SessionEntity } from './entities/session.entity.js';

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

    @InjectRepository(EventEntity)
    private readonly eventRepository: Repository<EventEntity>,

    @InjectRepository(SessionEntity)
    private readonly sessionRepository: Repository<SessionEntity>,
  ) {}

  // Return all events with filtering, sorting and pagination.
  async findAll(
    query: FindEventsQuery,
    user: EventViewer | null = null,
  ) {
    let result = (await this.eventRepository.find()).filter((event) => {
      // Admins can see every event.
      if (user?.role === UserRole.ADMIN) {
        return true;
      }

      // Organizers can see published events and their own drafts.
      if (
        user?.role === UserRole.ORGANIZER &&
        !user.mustChangePassword
      ) {
        return event.isPublished || event.createdBy === user.id;
      }

      // Public visitors and students see published events only.
      return event.isPublished;
    });

    // 1. Filter by category.
    if (query.category) {
      result = result.filter(
        (event) =>
          (event.category ?? '').toLowerCase() ===
          query.category!.toLowerCase(),
      );
    }

    // 2. Filter by location.
    if (query.location) {
      result = result.filter((event) =>
        (event.location ?? '')
          .toLowerCase()
          .includes(query.location!.toLowerCase()),
      );
    }

    // 3. Filter by publication status.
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

    // 4. Validate sorting options.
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

    // 5. Sort results.
    result = [...result].sort((a, b) => {
      const comparison =
        sortBy === 'title'
          ? a.title.localeCompare(b.title)
          : new Date(a.eventDate).getTime() -
            new Date(b.eventDate).getTime();

      return order === 'asc' ? comparison : -comparison;
    });

    // 6. Validate pagination.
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

    // 7. Paginate.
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
  async findUpcoming(user: EventViewer | null = null): Promise<Event[]> {
    const today = new Date();

    const events = await this.eventRepository.find();

    return events.filter(
      (event) =>
        this.canViewEvent(event, user) &&
        new Date(event.eventDate) >= today,
    );
  }

  // Find one event by ID.
  async findOne(id: string): Promise<EventEntity> {
    const event = await this.eventRepository.findOne({
      where: { id },
    });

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
  async findVisibleOne(
    id: string,
    user: EventViewer | null = null,
  ): Promise<Event> {
    const event = await this.findOne(id);

    if (!this.canViewEvent(event, user)) {
      throw new NotFoundException(`Event with ID ${id} not found`);
    }

    return event;
  }

  // Find sessions only for events the user can view.
  async findVisibleSessions(
    eventId: string,
    user: EventViewer | null = null,
  ): Promise<Session[]> {
    await this.findVisibleOne(eventId, user);

    return this.sessionRepository.find({
      where: { eventId },
    });
  }

  // Find one session only if its event is visible.
  async findVisibleSession(
    eventId: string,
    sessionId: string,
    user: EventViewer | null = null,
  ): Promise<Session> {
    await this.findVisibleOne(eventId, user);

    const session = await this.sessionRepository.findOne({
      where: {
        id: sessionId,
        eventId,
      },
    });

    if (!session) {
      throw new NotFoundException(
        `Session ${sessionId} not found for event ${eventId}`,
      );
    }

    return session;
  }

  // Find all sessions belonging to an event.
  async findSessions(eventId: string): Promise<Session[]> {
    await this.findOne(eventId);

    return this.sessionRepository.find({
      where: { eventId },
    });
  }

  // Find one session belonging to a specific event.
  async findOneSession(
    eventId: string,
    sessionId: string,
  ): Promise<Session> {
    await this.findOne(eventId);

    const session = await this.sessionRepository.findOne({
      where: {
        id: sessionId,
        eventId,
      },
    });

    if (!session) {
      throw new NotFoundException(
        `Session ${sessionId} not found for event ${eventId}`,
      );
    }

    return session;
  }

  // Create a session for an existing event.
  async createSession(
    data: Omit<Session, 'id'>,
  ): Promise<Session> {
    await this.findOne(data.eventId);

    const newSession = this.sessionRepository.create({
      id: `ses-${randomUUID()}`,
      ...data,
    });

    return this.sessionRepository.save(newSession);
  }

  // Update an existing session.
  async updateSession(
    eventId: string,
    sessionId: string,
    data: Partial<Omit<Session, 'id' | 'eventId'>>,
  ): Promise<Session> {
    const session = await this.findOneSession(eventId, sessionId);

    Object.assign(session, data);

    return this.sessionRepository.save(session);
  }

  // Delete a session from an event.
  async removeSession(
    eventId: string,
    sessionId: string,
  ): Promise<Session> {
    const session = await this.findOneSession(eventId, sessionId);

    await this.sessionRepository.remove(session);

    return session;
  }

  // Create a new event.
  async create(
    data: Omit<Event, 'id' | 'createdBy'>,
    userId: string,
  ): Promise<Event> {
    const newEvent = this.eventRepository.create({
      id: `evt-${randomUUID()}`,
      ...data,
      createdBy: userId,
    });

    return this.eventRepository.save(newEvent);
  }

  // Create an event imported by a trusted API integration.
  async createImported(
    data: Omit<Event, 'id' | 'createdBy'>,
  ): Promise<Event> {
    const newEvent = this.eventRepository.create({
      id: `evt-${randomUUID()}`,
      ...data,
    });

    return this.eventRepository.save(newEvent);
  }

  // Update an existing event.
  async update(
    id: string,
    data: Partial<Omit<Event, 'id' | 'createdBy'>>,
  ): Promise<Event> {
    const event = await this.findOne(id);

    Object.assign(event, data);

    return this.eventRepository.save(event);
  }

  // Delete an event.
  async remove(id: string): Promise<Event> {
    const event = await this.findOne(id);

    // Delete all sessions belonging to this event.
    await this.sessionRepository.delete({ eventId: id });

    // Delete the event.
    await this.eventRepository.remove(event);

    return event;
  }

  // Verify that the authenticated user can manage the parent event.
  private async assertCanManageEvent(
    eventId: string,
    user: PolicyUser,
  ): Promise<EventEntity> {
    const event = await this.findOne(eventId);

    this.eventOwnershipPolicy.assertCanManage(user, event);

    return event;
  }

async uploadPosterForUser(
    id: string,
    file: Express.Multer.File,
    user: PolicyUser,
  ): Promise<Event> {
    // Check ownership before writing the file.
    const event = await this.assertCanManageEvent(id, user);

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

    await this.eventRepository.update(id, {
      posterFile: filename,
    });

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
  async updateForUser(
    id: string,
    data: Partial<Omit<Event, 'id' | 'createdBy'>>,
    user: PolicyUser,
  ): Promise<Event> {
    await this.assertCanManageEvent(id, user);

    return this.update(id, data);
  }

  // Authorized event deletion.
  async removeForUser(
    id: string,
    user: PolicyUser,
  ): Promise<Event> {
    await this.assertCanManageEvent(id, user);

    return this.remove(id);
  }

  // Authorized session creation.
  async createSessionForUser(
    data: Omit<Session, 'id'>,
    user: PolicyUser,
  ): Promise<Session> {
    await this.assertCanManageEvent(data.eventId, user);

    return this.createSession(data);
  }

  // Authorized session update.
  async updateSessionForUser(
    eventId: string,
    sessionId: string,
    data: Partial<Omit<Session, 'id' | 'eventId'>>,
    user: PolicyUser,
  ): Promise<Session> {
    await this.assertCanManageEvent(eventId, user);

    return this.updateSession(eventId, sessionId, data);
  }

  // Authorized session deletion.
  async removeSessionForUser(
    eventId: string,
    sessionId: string,
    user: PolicyUser,
  ): Promise<Session> {
    await this.assertCanManageEvent(eventId, user);

    return this.removeSession(eventId, sessionId);
  }

}

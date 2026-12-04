
import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { EventsService } from './events.service';
import { UserRole } from '../users/types/user-role.enum.js';
import { EventOwnershipPolicy } from '../policies/event-ownership.policy.js';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { Express } from 'express';

describe('EventsService', () => {
  let service: EventsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [EventsService, EventOwnershipPolicy],
    }).compile();

    service = module.get<EventsService>(EventsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('event list visibility', () => {
    it('should exclude unpublished events from the public event list', () => {
      const result = service.findAll({});

      expect(result.items.some((event) => event.id === 'evt-104')).toBe(false);
    });

    it('should include unpublished events in the admin event list', () => {
      const admin = {
        id: 'admin-1',
        role: UserRole.ADMIN,
        mustChangePassword: false,
      };

      const result = service.findAll({}, admin);

      expect(result.items.some((event) => event.id === 'evt-104')).toBe(true);
    });

    it('should exclude unpublished events from the upcoming public list', () => {
      const result = service.findUpcoming(null);

      expect(result.some((event) => event.id === 'evt-104')).toBe(false);
    });

    it('should include upcoming unpublished events in the admin list', () => {
      const admin = {
        id: 'admin-1',
        role: UserRole.ADMIN,
        mustChangePassword: false,
      };

      const result = service.findUpcoming(admin);

      expect(result.some((event) => event.id === 'evt-104')).toBe(true);
    });
  });

  describe('event visibility', () => {
    it('should allow the public to view published events', () => {
      const event = service.findVisibleOne('evt-101', null);
      expect(event.isPublished).toBe(true);
    });

    it('should hide unpublished events from the public', () => {
      expect(() => service.findVisibleOne('evt-104', null)).toThrow(
        NotFoundException,
      );
    });

    it('should hide unpublished events from students', () => {
      const student = {
        id: 'student-1',
        role: UserRole.STUDENT,
        mustChangePassword: false,
      };

      expect(() => service.findVisibleOne('evt-104', student)).toThrow(
        NotFoundException,
      );
    });

    it('should allow admins to view unpublished events', () => {
      const admin = {
        id: 'admin-1',
        role: UserRole.ADMIN,
        mustChangePassword: false,
      };

      const event = service.findVisibleOne('evt-104', admin);
      expect(event.isPublished).toBe(false);
    });

    it('should allow organizers to view their own unpublished events', () => {
      const organizer = {
        id: 'organizer-1',
        role: UserRole.ORGANIZER,
        mustChangePassword: false,
      };

      const draft = service.create(
        {
          title: 'Organizer Test Draft',
          description: 'Testing organizer event visibility.',
          location: 'Main Campus',
          eventDate: '2026-12-20T09:00:00.000Z',
          category: 'technology',
          isPublished: false,
        },
        organizer.id,
      );

      const visibleEvent = service.findVisibleOne(draft.id, organizer);

      expect(visibleEvent.createdBy).toBe(organizer.id);
      expect(visibleEvent.isPublished).toBe(false);
    });

    it('should hide another organizer’s unpublished events', () => {
      const owner = {
        id: 'organizer-owner',
        role: UserRole.ORGANIZER,
        mustChangePassword: false,
      };

      const anotherOrganizer = {
        id: 'organizer-other',
        role: UserRole.ORGANIZER,
        mustChangePassword: false,
      };

      const draft = service.create(
        {
          title: 'Private Organizer Draft',
          description: 'Testing event ownership visibility.',
          location: 'Science Block',
          eventDate: '2026-12-21T09:00:00.000Z',
          category: 'science',
          isPublished: false,
        },
        owner.id,
      );

      expect(() =>
        service.findVisibleOne(draft.id, anotherOrganizer),
      ).toThrow(NotFoundException);
    });

    it('should hide an organizer’s own draft while they must change their password', () => {
      const organizer = {
        id: 'organizer-temporary',
        role: UserRole.ORGANIZER,
        mustChangePassword: false,
      };

      const draft = service.create(
        {
          title: 'Temporary Password Test Draft',
          description: 'Testing temporary password restrictions.',
          location: 'Business Block',
          eventDate: '2026-12-22T09:00:00.000Z',
          category: 'business',
          isPublished: false,
        },
        organizer.id,
      );

      expect(() =>
        service.findVisibleOne(draft.id, {
          ...organizer,
          mustChangePassword: true,
        }),
      ).toThrow(NotFoundException);
    });
  });

    describe('session management', () => {
    let eventId: string;
    let sessionId: string;

    beforeEach(() => {
      const event = service.create(
        {
          title: 'Session Test Event',
          description: 'Testing session management.',
          location: 'Main Campus',
          eventDate: '2026-12-25T09:00:00.000Z',
          category: 'technology',
          isPublished: true,
        },
        'organizer-session-test',
      );

      eventId = event.id;

      const session = service.createSession({
        eventId,
        title: 'Opening Session',
        startsAt: '2026-12-25T09:00:00.000Z',
        endsAt: '2026-12-25T10:00:00.000Z',
        room: 'Room 101',
      });

      sessionId = session.id;
    });

    it('should create a session for an existing event', () => {
      const result = service.createSession({
        eventId,
        title: 'Workshop',
        startsAt: '2026-12-25T10:00:00.000Z',
        endsAt: '2026-12-25T11:00:00.000Z',
        room: 'Room 102',
      });

      expect(result.id).toBeDefined();
      expect(result.eventId).toBe(eventId);
      expect(result.title).toBe('Workshop');
    });

    it('should reject creating a session for a nonexistent event', () => {
      expect(() =>
        service.createSession({
          eventId: 'missing-event',
          title: 'Invalid Session',
          startsAt: '2026-12-25T09:00:00.000Z',
          endsAt: '2026-12-25T10:00:00.000Z',
          room: 'Room 101',
        }),
      ).toThrow(NotFoundException);
    });

    it('should update an existing session', () => {
      const result = service.updateSession(eventId, sessionId, {
        title: 'Updated Opening Session',
        room: 'Room 201',
      });

      expect(result.title).toBe('Updated Opening Session');
      expect(result.room).toBe('Room 201');
      expect(result.eventId).toBe(eventId);
    });

    it('should reject updating a nonexistent session', () => {
      expect(() =>
        service.updateSession(eventId, 'missing-session', {
          title: 'Updated Session',
        }),
      ).toThrow(NotFoundException);
    });

    it('should delete an existing session', () => {
      const result = service.removeSession(eventId, sessionId);

      expect(result.id).toBe(sessionId);
      expect(() =>
        service.findOneSession(eventId, sessionId),
      ).toThrow(NotFoundException);
    });

    it('should reject deleting a nonexistent session', () => {
      expect(() =>
        service.removeSession(eventId, 'missing-session'),
      ).toThrow(NotFoundException);
    });
  });

  describe('service-level ownership authorization', () => {
    let ownedEventId: string;

    beforeEach(() => {
      const event = service.create(
        {
          title: 'Ownership Authorization Test',
          description: 'Testing service-level ownership checks.',
          location: 'Main Campus',
          eventDate: '2026-12-25T09:00:00.000Z',
          category: 'technology',
          isPublished: true,
        },
        'owner-organizer-id',
      );

      ownedEventId = event.id;
    });

    it('should return 404 when another organizer updates an event', () => {
      expect(() =>
        service.updateForUser(
          ownedEventId,
          { title: 'Unauthorized Update' },
          { id: 'other-organizer-id', role: UserRole.ORGANIZER },
        ),
      ).toThrow(NotFoundException);
    });

    it('should return 403 when a student attempts to update an event', () => {
      expect(() =>
        service.updateForUser(
          ownedEventId,
          { title: 'Student Update' },
          { id: 'student-id', role: UserRole.STUDENT },
        ),
      ).toThrow(ForbiddenException);
    });

    it('should return 404 when another organizer creates a session for the event', () => {
      expect(() =>
        service.createSessionForUser(
          {
            eventId: ownedEventId,
            title: 'Unauthorized Session',
            startsAt: '2026-12-25T09:00:00.000Z',
            endsAt: '2026-12-25T10:00:00.000Z',
            room: 'Room 101',
          },
          { id: 'other-organizer-id', role: UserRole.ORGANIZER },
        ),
      ).toThrow(NotFoundException);
    });
  });

    describe('poster upload authorization', () => {
    it('should allow an organizer to upload a poster to their own event', async () => {
      const organizer = {
        id: 'poster-owner-1',
        role: UserRole.ORGANIZER,
        mustChangePassword: false,
      };

      const event = service.create(
        {
          title: 'Poster Upload Test',
          description: 'Test event',
          location: 'Main Campus',
          eventDate: '2026-12-20T09:00:00.000Z',
          category: 'technology',
          isPublished: true,
        },
        organizer.id,
      );

      const file = {
        mimetype: 'image/png',
        size: 8,
        buffer: Buffer.from([
          0x89, 0x50, 0x4e, 0x47,
          0x0d, 0x0a, 0x1a, 0x0a,
        ]),
      } as Express.Multer.File;

      const result = await service.uploadPosterForUser(
        event.id,
        file,
        organizer,
      );

      expect(result.posterFile).toMatch(/\.png$/);

      await unlink(join(process.cwd(), 'uploads', result.posterFile!));
    });

    it('should deny another organizer from uploading a poster', async () => {
      const owner = {
        id: 'poster-owner-2',
        role: UserRole.ORGANIZER,
        mustChangePassword: false,
      };

      const otherOrganizer = {
        id: 'poster-other-2',
        role: UserRole.ORGANIZER,
        mustChangePassword: false,
      };

      const event = service.create(
        {
          title: 'Poster Ownership Test',
          description: 'Test event',
          location: 'Main Campus',
          eventDate: '2026-12-20T09:00:00.000Z',
          category: 'technology',
          isPublished: true,
        },
        owner.id,
      );


      const file = {
        mimetype: 'image/png',
        size: 8,
        buffer: Buffer.from([
          0x89, 0x50, 0x4e, 0x47,
          0x0d, 0x0a, 0x1a, 0x0a,
        ]),
      } as Express.Multer.File;

      await expect(
        service.uploadPosterForUser(event.id, file, otherOrganizer),
      ).rejects.toThrow(NotFoundException);
    });
  });

});

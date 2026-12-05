
import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { EventsService } from './events.service';
import { UserRole } from '../users/types/user-role.enum.js';
import { EventOwnershipPolicy } from '../policies/event-ownership.policy.js';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { Express } from 'express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EventEntity } from './entities/event.entity.js';
import { SessionEntity } from './entities/session.entity.js';
import { jest } from '@jest/globals';

describe('EventsService', () => {
  let service: EventsService;

  let mockEvents: EventEntity[];
  let mockSessions: SessionEntity[];

  beforeEach(async () => {
    mockEvents = [
      {
        id: 'evt-101',
        title: 'Technology Innovation Day',
        description: 'Technology event',
        location: 'Main Campus',
        eventDate: '2026-12-20T09:00:00.000Z',
        category: 'technology',
        isPublished: true,
        createdBy: 'organizer-1',
        posterFile: null,
      },
      {
        id: 'evt-104',
        title: 'Environmental Awareness Workshop',
        description: 'Draft event',
        location: 'Main Campus',
        eventDate: '2026-12-21T09:00:00.000Z',
        category: 'environment',
        isPublished: false,
        createdBy: 'organizer-1',
        posterFile: null,
      },
    ];

    mockSessions = [];

    const eventRepositoryMock = {
      find: jest.fn().mockImplementation(async () => mockEvents),
      findOne: jest.fn().mockImplementation(async (options: any) =>
        mockEvents.find((event) => event.id === options.where.id) ?? null,
      ),
      create: jest.fn((data: any) => data),
      save: jest.fn().mockImplementation(async (event: EventEntity) => {
        const index = mockEvents.findIndex((item) => item.id === event.id);

        if (index === -1) {
          mockEvents.push(event);
        } else {
          mockEvents[index] = event;
        }

        return event;
      }),
      remove: jest.fn().mockImplementation(async (event: EventEntity) => {
        mockEvents = mockEvents.filter((item) => item.id !== event.id);
        return event;
      }),
      update: jest.fn().mockResolvedValue(undefined),
      delete: jest.fn().mockImplementation(async (options: any) => {
        mockEvents = mockEvents.filter((event) => event.id !== options.id);
      }),
    };

    const sessionRepositoryMock = {
      find: jest.fn().mockImplementation(async (options: any) => {
        if (options?.where?.eventId) {
          return mockSessions.filter(
            (session) => session.eventId === options.where.eventId,
          );
        }

        return mockSessions;
      }),
      findOne: jest.fn().mockImplementation(async (options: any) =>
        mockSessions.find(
          (session) =>
            session.id === options.where.id &&
            (!options.where.eventId ||
              session.eventId === options.where.eventId),
        ) ?? null,
      ),
      create: jest.fn((data: any) => data),
      save: jest.fn().mockImplementation(async (session: SessionEntity) => {
        const index = mockSessions.findIndex(
          (item) => item.id === session.id,
        );

        if (index === -1) {
          mockSessions.push(session);
        } else {
          mockSessions[index] = session;
        }

        return session;
      }),
      remove: jest.fn().mockImplementation(async (session: SessionEntity) => {
        mockSessions = mockSessions.filter((item) => item.id !== session.id);
        return session;
      }),
      delete: jest.fn().mockImplementation(async (options: any) => {
        mockSessions = mockSessions.filter(
          (session) => session.eventId !== options.eventId,
        );
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EventsService,
        EventOwnershipPolicy,
        {
          provide: getRepositoryToken(EventEntity),
          useValue: eventRepositoryMock,
        },
        {
          provide: getRepositoryToken(SessionEntity),
          useValue: sessionRepositoryMock,
        },
      ],
    }).compile();

    service = module.get<EventsService>(EventsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('event list visibility', () => {
    it('should exclude unpublished events from the public event list', async () => {
      const result = await service.findAll({});

      expect(result.items.some((event) => event.id === 'evt-104')).toBe(false);
    });

    it('should include unpublished events in the admin event list', async () => {
      const admin = {
        id: 'admin-1',
        role: UserRole.ADMIN,
        mustChangePassword: false,
      };

      const result = await service.findAll({}, admin);

      expect(result.items.some((event) => event.id === 'evt-104')).toBe(true);
    });

    it('should exclude unpublished events from the upcoming public list', async () => {
      const result = await service.findUpcoming(null);

      expect(result.some((event) => event.id === 'evt-104')).toBe(false);
    });

    it('should include upcoming unpublished events in the admin list', async () => {
      const admin = {
        id: 'admin-1',
        role: UserRole.ADMIN,
        mustChangePassword: false,
      };

      const result = await service.findUpcoming(admin);

      expect(result.some((event) => event.id === 'evt-104')).toBe(true);
    });
  });

  describe('event visibility', () => {
    it('should allow the public to view published events', async () => {
      const event = await service.findVisibleOne('evt-101', null);
      expect(event.isPublished).toBe(true);
    });

    it('should hide unpublished events from the public', async () => {
      await expect(
        service.findVisibleOne('evt-104', null),
      ).rejects.toThrow(NotFoundException);
    });

    it('should hide unpublished events from students', async () => {
      const student = {
        id: 'student-1',
        role: UserRole.STUDENT,
        mustChangePassword: false,
      };

      await expect(
        service.findVisibleOne('evt-104', student),
      ).rejects.toThrow(NotFoundException);
    });

    it('should allow admins to view unpublished events', async () => {
      const admin = {
        id: 'admin-1',
        role: UserRole.ADMIN,
        mustChangePassword: false,
      };

      const event = await service.findVisibleOne('evt-104', admin);
      expect(event.isPublished).toBe(false);
    });

    it('should allow organizers to view their own unpublished events', async () => {
      const organizer = {
        id: 'organizer-1',
        role: UserRole.ORGANIZER,
        mustChangePassword: false,
      };

      const draft = await service.create(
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

      const visibleEvent = await service.findVisibleOne(draft.id, organizer);

      expect(visibleEvent.createdBy).toBe(organizer.id);
      expect(visibleEvent.isPublished).toBe(false);
    });

    it('should hide another organizer’s unpublished events', async () => {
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

      const draft = await service.create(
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

      await expect(
        service.findVisibleOne(draft.id, anotherOrganizer),
      ).rejects.toThrow(NotFoundException);
    });

    it('should hide an organizer’s own draft while they must change their password', async () => {
      const organizer = {
        id: 'organizer-temporary',
        role: UserRole.ORGANIZER,
        mustChangePassword: false,
      };

      const draft = await service.create(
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

      await expect(
        service.findVisibleOne(draft.id, {
          ...organizer,
          mustChangePassword: true,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

    describe('session management', () => {
      let eventId: string;
      let sessionId: string;

      beforeEach(async () => {
        const event = await service.create(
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

        const session = await service.createSession({
          eventId,
          title: 'Opening Session',
          startsAt: '2026-12-25T09:00:00.000Z',
          endsAt: '2026-12-25T10:00:00.000Z',
          room: 'Room 101',
        });

        sessionId = session.id;
      });

      it('should create a session for an existing event', async () => {
        const result = await service.createSession({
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

      it('should reject creating a session for a nonexistent event', async () => {
        await expect(
          service.createSession({
            eventId: 'missing-event',
            title: 'Invalid Session',
            startsAt: '2026-12-25T09:00:00.000Z',
            endsAt: '2026-12-25T10:00:00.000Z',
            room: 'Room 101',
          }),
        ).rejects.toThrow(NotFoundException);
      });

      it('should update an existing session', async () => {
        const result = await service.updateSession(eventId, sessionId, {
          title: 'Updated Opening Session',
          room: 'Room 201',
        });

        expect(result.title).toBe('Updated Opening Session');
        expect(result.room).toBe('Room 201');
        expect(result.eventId).toBe(eventId);
      });

      it('should reject updating a nonexistent session', async () => {
        await expect(
          service.updateSession(eventId, 'missing-session', {
            title: 'Updated Session',
          }),
        ).rejects.toThrow(NotFoundException);
      });

      it('should delete an existing session', async () => {
        const result = await service.removeSession(eventId, sessionId);

        expect(result.id).toBe(sessionId);

        await expect(
          service.findOneSession(eventId, sessionId),
        ).rejects.toThrow(NotFoundException);
      });

      it('should reject deleting a nonexistent session', async () => {
        await expect(
          service.removeSession(eventId, 'missing-session'),
        ).rejects.toThrow(NotFoundException);
      });
    });

  describe('service-level ownership authorization', () => {
    let ownedEventId: string;

    beforeEach(async () => {
      const event = await service.create(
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

    it('should return 404 when another organizer updates an event', async () => {
      await expect(
        service.updateForUser(
          ownedEventId,
          { title: 'Unauthorized Update' },
          { id: 'other-organizer-id', role: UserRole.ORGANIZER },
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('should return 403 when a student attempts to update an event', async () => {
      await expect(
        service.updateForUser(
          ownedEventId,
          { title: 'Student Update' },
          { id: 'student-id', role: UserRole.STUDENT },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should return 404 when another organizer creates a session for the event', async () => {
      await expect(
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
      ).rejects.toThrow(NotFoundException);
    });
  });

    describe('poster upload authorization', () => {
    it('should allow an organizer to upload a poster to their own event', async () => {
      const organizer = {
        id: 'poster-owner-1',
        role: UserRole.ORGANIZER,
        mustChangePassword: false,
      };

      const event = await service.create(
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

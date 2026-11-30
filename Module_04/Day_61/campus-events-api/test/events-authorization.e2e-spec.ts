
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import { App } from 'supertest/types';
import { jest } from '@jest/globals';

import { AppModule } from '../src/app.module';
import { UsersService } from '../src/users/users.service';

describe('Event and Session Authorization API (e2e)', () => {
  jest.setTimeout(120000);

  let app: INestApplication<App>;

  let adminToken: string;
  let organizerAToken: string;
  let organizerBToken: string;
  let studentToken: string;

  let eventAId: string;
  let sessionAId: string;

  const runId = `${Date.now()}-${process.pid}`;

  const organizerAEmail = `organizer-a-${runId}@example.com`;
  const organizerBEmail = `organizer-b-${runId}@example.com`;
  const studentEmail = `student-${runId}@example.com`;

  const temporaryPassword = 'TemporaryPass123!';
  const organizerAPassword = 'OrganizerAPassword123!';
  const organizerBPassword = 'OrganizerBPassword123!';
  const studentPassword = 'StudentPassword123!';

  beforeAll(async () => {
    process.env.JWT_ACCESS_SECRET ??=
      'test-access-secret-at-least-32-characters';

    process.env.JWT_REFRESH_SECRET ??=
      'test-refresh-secret-at-least-32-characters';

    const moduleFixture: TestingModule =
      await Test.createTestingModule({
        imports: [AppModule],
      }).compile();

    app = moduleFixture.createNestApplication();

    app.setGlobalPrefix('api');

    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );

    await app.init();

    // Read the existing administrator credentials from configuration.
    const configService = app.get(ConfigService);

    const adminEmail =
      configService.get<string>('ADMIN_EMAIL');

    const adminPassword =
      configService.get<string>('ADMIN_PASSWORD');

    if (!adminEmail || !adminPassword) {
      throw new Error(
        'ADMIN_EMAIL and ADMIN_PASSWORD must be configured for these tests',
      );
    }

    // 1. Log in as the seeded administrator.
    const adminLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: adminEmail,
        password: adminPassword,
      })
      .expect(201);

    adminToken = adminLogin.body.access_token;

    // 2. Admin creates Organizer A.
    await request(app.getHttpServer())
      .post('/api/users/organizers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Organizer A Test',
        email: organizerAEmail,
        password: temporaryPassword,
      })
      .expect(201);

    // 3. Admin creates Organizer B.
    await request(app.getHttpServer())
      .post('/api/users/organizers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Organizer B Test',
        email: organizerBEmail,
        password: temporaryPassword,
      })
      .expect(201);

    // 4. Organizer A logs in with the temporary password.
    const organizerALogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: organizerAEmail,
        password: temporaryPassword,
      })
      .expect(201);

    expect(
      organizerALogin.body.user.mustChangePassword,
    ).toBe(true);

    const temporaryTokenA =
      organizerALogin.body.access_token;

    // An organizer cannot create events before changing password.
    await request(app.getHttpServer())
      .post('/api/events')
      .set('Authorization', `Bearer ${temporaryTokenA}`)
      .send({
        title: 'Blocked Test Event',
        description: 'This should not be created',
        location: 'Test Campus',
        eventDate: '2027-01-10T09:00:00.000Z',
        category: 'technology',
        isPublished: true,
      })
      .expect(403);

    // 5. Organizer A changes the temporary password.
    await request(app.getHttpServer())
      .patch('/api/auth/change-password')
      .set('Authorization', `Bearer ${temporaryTokenA}`)
      .send({
        currentPassword: temporaryPassword,
        newPassword: organizerAPassword,
      })
      .expect(200);

    // Log in again using the new password.
    const organizerANewLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: organizerAEmail,
        password: organizerAPassword,
      })
      .expect(201);

    organizerAToken = organizerANewLogin.body.access_token;

    expect(
      organizerANewLogin.body.user.mustChangePassword,
    ).toBe(false);

    // 6. Organizer B changes their temporary password.
    const organizerBLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: organizerBEmail,
        password: temporaryPassword,
      })
      .expect(201);

    await request(app.getHttpServer())
      .patch('/api/auth/change-password')
      .set(
        'Authorization',
        `Bearer ${organizerBLogin.body.access_token}`,
      )
      .send({
        currentPassword: temporaryPassword,
        newPassword: organizerBPassword,
      })
      .expect(200);

    const organizerBNewLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: organizerBEmail,
        password: organizerBPassword,
      })
      .expect(201);

    organizerBToken = organizerBNewLogin.body.access_token;

    // 7. Organizer A creates their own published event.
    const eventResponse = await request(app.getHttpServer())
      .post('/api/events')
      .set('Authorization', `Bearer ${organizerAToken}`)
      .send({
        title: 'Organizer A Authorization Test Event',
        description: 'Event used for session authorization tests',
        location: 'Test Campus',
        eventDate: '2027-01-10T09:00:00.000Z',
        category: 'technology',
        isPublished: true,
      })
      .expect(201);

    eventAId = eventResponse.body.id;

    // 8. Register and log in as a student.
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Authorization Test Student',
        email: studentEmail,
        password: studentPassword,
      })
      .expect(201);

    const studentLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: studentEmail,
        password: studentPassword,
      })
      .expect(201);

    studentToken = studentLogin.body.access_token;
  });

  afterAll(async () => {
    if (!app) {
      return;
    }

    try {
      // Remove only the test users created by this test.
      const usersService = app.get(UsersService);

      for (const email of [
        organizerAEmail,
        organizerBEmail,
        studentEmail,
      ]) {
        const user = await usersService.findByEmail(email);

        if (user) {
          await usersService.remove(user.id);
        }
      }
    } finally {
      await app.close();
    }
  });

  it('1. allows an organizer to create a session for their own event', async () => {
    const response = await request(app.getHttpServer())
      .post(`/api/events/${eventAId}/sessions`)
      .set('Authorization', `Bearer ${organizerAToken}`)
      .send({
        title: 'Organizer A Test Session',
        startsAt: '2027-01-10T09:00:00.000Z',
        endsAt: '2027-01-10T10:00:00.000Z',
        room: 'Room A',
      })
      .expect(201);

    expect(response.body.id).toBeDefined();
    expect(response.body.eventId).toBe(eventAId);

    sessionAId = response.body.id;
  });

  it('2. allows students to view published event sessions', async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/events/${eventAId}/sessions`)
      .set('Authorization', `Bearer ${studentToken}`)
      .expect(200);

    expect(
      response.body.some(
        (session: { id: string }) => session.id === sessionAId,
      ),
    ).toBe(true);
  });

  it('3. prevents another organizer from creating a session for someone else event', async () => {
    await request(app.getHttpServer())
      .post(`/api/events/${eventAId}/sessions`)
      .set('Authorization', `Bearer ${organizerBToken}`)
      .send({
        title: 'Unauthorized Session',
        startsAt: '2027-01-10T11:00:00.000Z',
        endsAt: '2027-01-10T12:00:00.000Z',
        room: 'Room B',
      })
      .expect(403);
  });

  it('4. prevents another organizer from updating someone else session', async () => {
    await request(app.getHttpServer())
      .patch(`/api/events/${eventAId}/sessions/${sessionAId}`)
      .set('Authorization', `Bearer ${organizerBToken}`)
      .send({
        room: 'Unauthorized Room',
      })
      .expect(403);
  });

  it('5. prevents another organizer from deleting someone else session', async () => {
    await request(app.getHttpServer())
      .delete(`/api/events/${eventAId}/sessions/${sessionAId}`)
      .set('Authorization', `Bearer ${organizerBToken}`)
      .expect(403);
  });

  it('6. allows the administrator to update another organizer session', async () => {
    const response = await request(app.getHttpServer())
      .patch(`/api/events/${eventAId}/sessions/${sessionAId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        room: 'Admin Updated Room',
      })
      .expect(200);

    expect(response.body.room).toBe('Admin Updated Room');
  });

  it('7. prevents students from creating sessions', async () => {
    await request(app.getHttpServer())
      .post(`/api/events/${eventAId}/sessions`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        title: 'Student Unauthorized Session',
        startsAt: '2027-01-10T13:00:00.000Z',
        endsAt: '2027-01-10T14:00:00.000Z',
        room: 'Room C',
      })
      .expect(403);
  });

  it('8. prevents students from updating sessions', async () => {
    await request(app.getHttpServer())
      .patch(`/api/events/${eventAId}/sessions/${sessionAId}`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        room: 'Student Updated Room',
      })
      .expect(403);
  });

  it('9. prevents students from deleting sessions', async () => {
    await request(app.getHttpServer())
      .delete(`/api/events/${eventAId}/sessions/${sessionAId}`)
      .set('Authorization', `Bearer ${studentToken}`)
      .expect(403);
  });

  it('10. allows an organizer to update their own session', async () => {
    const response = await request(app.getHttpServer())
      .patch(`/api/events/${eventAId}/sessions/${sessionAId}`)
      .set('Authorization', `Bearer ${organizerAToken}`)
      .send({
        room: 'Organizer A Updated Room',
      })
      .expect(200);

    expect(response.body.room).toBe('Organizer A Updated Room');
  });

  it('11. allows an organizer to delete their own session', async () => {
    await request(app.getHttpServer())
      .delete(`/api/events/${eventAId}/sessions/${sessionAId}`)
      .set('Authorization', `Bearer ${organizerAToken}`)
      .expect(200);
  });
});

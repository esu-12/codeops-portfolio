
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { PermissionsGuard } from '../permissions/permissions.guard.js';
import { EventOwnershipPolicy } from '../policies/event-ownership.policy.js';
import { EventsController } from './events.controller.js';
import { EventsService } from './events.service.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventEntity } from './entities/event.entity.js';
import { SessionEntity } from './entities/session.entity.js';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([EventEntity, SessionEntity]), ],
  controllers: [EventsController],
  providers: [
    EventsService,
    RolesGuard,
    PermissionsGuard,
    EventOwnershipPolicy,
  ],
})
export class EventsModule {}
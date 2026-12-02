import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Event } from '../events/types/event.interface.js';
import { UserRole } from '../users/types/user-role.enum.js';

export interface PolicyUser {
  id: string;
  role: UserRole;
}

@Injectable()
export class EventOwnershipPolicy {
  canManage(user: PolicyUser, event: Event): boolean {
    if (user.role === UserRole.ADMIN) {
      return true;
    }

    if (user.role === UserRole.ORGANIZER) {
      return event.createdBy === user.id;
    }

    return false;
  }

  assertCanManage(user: PolicyUser, event: Event): void {
    if (user.role === UserRole.ADMIN) {
      return;
    }

    if (user.role === UserRole.ORGANIZER) {
      if (event.createdBy !== user.id) {
        throw new NotFoundException('Event not found');
      }

      return;
    }

    throw new ForbiddenException(
      'You do not have permission to manage this event',
    );
  }
}

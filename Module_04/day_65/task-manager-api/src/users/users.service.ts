
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import { User } from './types/user.interface';
import { UserRole } from './types/user-role.enum';

@Injectable()
export class UsersService {
  private readonly users: User[] = [];

  async createUser(
    name: string,
    email: string,
    password: string,
    role: UserRole = UserRole.USER,
  ): Promise<User> {
    const normalizedEmail = email.trim().toLowerCase();

    const existingUser = this.users.find(
      (user) => user.email === normalizedEmail,
    );

    if (existingUser) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const user: User = {
      id: randomUUID(),
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role,
      createdAt: new Date(),
    };

    this.users.push(user);

    return user;
  }

  findByEmail(email: string): User | undefined {
    const normalizedEmail = email.trim().toLowerCase();

    return this.users.find(
      (user) => user.email === normalizedEmail,
    );
  }

  findById(id: string): User {
    const user = this.users.find((item) => item.id === id);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  findAll(): User[] {
    return [...this.users];
  }
}

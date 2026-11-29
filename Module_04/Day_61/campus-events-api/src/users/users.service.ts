import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { User } from './entities/user.entity.js';
import { UserRole } from './types/user-role.enum.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  async findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findOne({
      where: { email: email.toLowerCase() },
    });
  }

  async findById(id: string): Promise<User | null> {
    return this.usersRepository.findOne({
      where: { id },
    });
  }

  async create(
    name: string,
    email: string,
    hashedPassword: string,
    role: UserRole = UserRole.STUDENT,
    mustChangePassword = false,
  ): Promise<User> {
    const normalizedEmail = email.toLowerCase();

    const existingUser = await this.findByEmail(normalizedEmail);

    if (existingUser) {
      throw new ConflictException('Email is already registered');
    }

    const user = this.usersRepository.create({
      name,
      email: normalizedEmail,
      password: hashedPassword,
      role,
      mustChangePassword,
    });

    return this.usersRepository.save(user);
  }

  async findAll(): Promise<User[]> {
    return this.usersRepository.find();
  }

  async updateRole(id: string, role: UserRole): Promise<User> {
    const user = await this.findById(id);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    user.role = role;

    return this.usersRepository.save(user);
  }

  async updatePassword(
    id: string,
    hashedPassword: string,
  ): Promise<User> {
    const user = await this.findById(id);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    user.password = hashedPassword;
    user.mustChangePassword = false;

    return this.usersRepository.save(user);
  }

  async remove(id: string): Promise<void> {
    const result = await this.usersRepository.delete(id);

    if (result.affected === 0) {
      throw new NotFoundException('User not found');
    }
  }

async updateRefreshHash(
  id: string,
  refreshHash: string | null,
): Promise<User> {
  const user = await this.usersRepository
    .createQueryBuilder('user')
    .addSelect('user.refreshHash')
    .where('user.id = :id', { id })
    .getOne();

  if (!user) {
    throw new NotFoundException('User not found');
  }

  user.refreshHash = refreshHash;

  return this.usersRepository.save(user);
}

async findByRefreshHash(id: string): Promise<User | null> {
  return this.usersRepository
    .createQueryBuilder('user')
    .addSelect('user.refreshHash')
    .where('user.id = :id', { id })
    .getOne();
}
}

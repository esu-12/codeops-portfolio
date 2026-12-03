import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Task } from './types/task/task.interface';
import { CreateTaskDto } from './dto/create-task/create-task';
import { UpdateTaskDto } from './dto/update-task/update-task';

@Injectable()
export class TasksService {
  private readonly tasks: Task[] = [];

  create(ownerId: string, dto: CreateTaskDto): Task {
    const now = new Date();

    const task: Task = {
      id: randomUUID(),
      title: dto.title,
      description: dto.description,
      completed: false,
      ownerId,
      createdAt: now,
      updatedAt: now,
    };

    this.tasks.push(task);

    return task;
  }

  findAllForOwner(ownerId: string): Task[] {
    return this.tasks.filter((task) => task.ownerId === ownerId);
  }

  findAll(): Task[] {
    return [...this.tasks];
  }

  findOneForOwner(id: string, ownerId: string): Task {
    const task = this.tasks.find(
      (item) => item.id === id && item.ownerId === ownerId,
    );

    if (!task) {
      throw new NotFoundException('Task not found');
    }

    return task;
  }

  update(
    id: string,
    ownerId: string,
    dto: UpdateTaskDto,
  ): Task {
    const task = this.findOneForOwner(id, ownerId);

    Object.assign(task, dto, { updatedAt: new Date() });

    return task;
  }

  remove(id: string, ownerId: string): void {
    const task = this.findOneForOwner(id, ownerId);
    const index = this.tasks.indexOf(task);

    this.tasks.splice(index, 1);
  }
}

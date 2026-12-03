export interface Task {
  id: string;
  title: string;
  description?: string;
  completed: boolean;
  ownerId: string;
  createdAt: Date;
  updatedAt: Date;
}

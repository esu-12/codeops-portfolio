import {
  Column,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';

@Entity('events')
export class EventEntity {
  @PrimaryColumn({ type: 'varchar' })
  id: string;

  @Column({ type: 'varchar' })
  title: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'varchar' })
  location: string;

  @Column({ type: 'varchar' })
  eventDate: string;

  @Column({ type: 'varchar' })
  category: string;

  @Column({ type: 'boolean', default: false })
  isPublished: boolean;

  @Index()
  @Column({ type: 'varchar', nullable: true })
  createdBy: string | null;

  @Column({ type: 'varchar', nullable: true })
  posterFile: string | null;
}

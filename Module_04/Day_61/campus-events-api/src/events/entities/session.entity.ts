import {
  Column,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';

@Entity('event_sessions')
export class SessionEntity {
  @PrimaryColumn({ type: 'varchar' })
  id: string;

  @Index()
  @Column({ type: 'varchar' })
  eventId: string;

  @Column({ type: 'varchar' })
  title: string;

  @Column({ type: 'varchar' })
  startsAt: string;

  @Column({ type: 'varchar' })
  endsAt: string;

  @Column({ type: 'varchar' })
  room: string;
}

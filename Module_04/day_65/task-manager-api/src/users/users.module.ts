
import { Module } from '@nestjs/common';
import { UsersService } from './users.service';
import { StaffSeedService } from './staff-seed.service';

@Module({
  providers: [UsersService, StaffSeedService],
  exports: [UsersService],
})
export class UsersModule {}

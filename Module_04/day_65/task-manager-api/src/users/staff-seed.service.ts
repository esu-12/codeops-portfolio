
import {
  Injectable,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UsersService } from './users.service';
import { UserRole } from './types/user-role.enum';

@Injectable()
export class StaffSeedService implements OnModuleInit {
  constructor(
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
  ) {}

  async onModuleInit() {
    const name = this.configService.get<string>('STAFF_NAME');
    const email = this.configService.get<string>('STAFF_EMAIL');
    const password = this.configService.get<string>('STAFF_PASSWORD');

    if (!name || !email || !password) {
      throw new Error(
        'STAFF_NAME, STAFF_EMAIL, and STAFF_PASSWORD must be configured',
      );
    }

    if (!this.usersService.findByEmail(email)) {
      await this.usersService.createUser(
        name,
        email,
        password,
        UserRole.STAFF,
      );

      console.log('Staff account seeded successfully');
    }
  }
}

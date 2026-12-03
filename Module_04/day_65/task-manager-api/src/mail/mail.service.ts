import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    private readonly configService: ConfigService,
  ) {}

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async sendWelcomeEmail(
    email: string,
    name: string,
  ): Promise<boolean> {
    const host = this.configService.get<string>('SMTP_HOST');
    const port = Number(
      this.configService.get<string>('SMTP_PORT') || 587,
    );
    const user = this.configService.get<string>('SMTP_USER');
    const password =
    this.configService.get<string>('SMTP_PASS') ||
    this.configService.get<string>('SMTP_PASSWORD');
    const from = this.configService.get<string>('SMTP_FROM');

    if (!host || !user || !password || !from) {
      this.logger.warn(
        'SMTP is not configured. Welcome email was skipped.',
      );
      return false;
    }

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: {
        user,
        pass: password,
      },
    });

    const safeName = this.escapeHtml(name);

    try {
      const info = await transporter.sendMail({
        from,
        to: email,
        subject: 'Welcome to Task Manager',
        text: `Hello ${name}, welcome to Task Manager!`,
        html: `
          <h2>Welcome, ${safeName}!</h2>
          <p>Your Task Manager account has been created successfully.</p>
        `,
      });

      const previewUrl = nodemailer.getTestMessageUrl(info);

      if (previewUrl) {
        this.logger.log(`Ethereal email preview: ${previewUrl}`);
      }

      this.logger.log(`Welcome email sent to ${email}`);
      return true;
    } catch (error) {
      this.logger.error(
        'Failed to send welcome email',
        error instanceof Error ? error.message : String(error),
      );

      return false;
    }
  }
}

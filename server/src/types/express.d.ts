import type { AppUser, MailAccount } from '../services/accounts';

declare global {
  namespace Express {
    interface Request {
      auth?: {
        sessionId?: string;
        sessionToken?: string;
        user: AppUser;
      };
      account?: MailAccount;
    }
  }
}

export {};

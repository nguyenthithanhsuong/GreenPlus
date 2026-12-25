import { hashPassword, verifyPassword } from "../../../../../packages/supabase-shared/src/identity-crypto.mjs";

export interface PasswordHasherStrategy {
  hash(password: string): Promise<string>;
  compare(password: string, hash: string): Promise<boolean>;
}

export class Pbkdf2HasherStrategy implements PasswordHasherStrategy {
  async hash(password: string): Promise<string> {
    return hashPassword(password);
  }

  async compare(password: string, storedHash: string): Promise<boolean> {
    return verifyPassword(password, storedHash);
  }
}

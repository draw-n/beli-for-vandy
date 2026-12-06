import type { AuthService } from '../auth.service';
import type { Account } from '../types/auth';

export function authenticate(
  auth: AuthService,
  overrides: Partial<Account> = {},
): Account {
  const account: Account = {
    uuid: 'test-user',
    username: 'test-user',
    first_name: 'Test',
    last_name: 'User',
    email: 'test@example.com',
    year_graduation: 2027,
    type: 'student',
    home_city: 'Nashville',
    created_at: '2026-01-01T00:00:00Z',
    role: 'user',
    status: 'active',
    ...overrides,
  };
  auth.setSession({ ...account, csrf_token: 'test-csrf-token' });
  return account;
}

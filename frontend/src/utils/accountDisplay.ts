import { StudentAccount } from '../types/index.js';

/**
 * Extract the student's actual section/division from their synced profile.
 * Returns null if Juno ERP did not provide a division/section, rather than faking "Div A".
 */
export function getAccountDivision(account?: StudentAccount | null): string | null {
  if (!account) return null;
  if (typeof account.division === 'string' && account.division.trim()) {
    return account.division.trim().toUpperCase();
  }
  if (typeof account.semester === 'string') {
    const match = account.semester.match(/(?:DIV(?:ISION)?|SEC(?:TION)?|BATCH)\s*[-:]?\s*([A-Z0-9]+)/i);
    if (match?.[1]) {
      return match[1].toUpperCase();
    }
  }
  return null;
}

/**
 * Format a clean badge label for division/section or fall back to semester.
 */
export function getAccountSectionBadge(account?: StudentAccount | null): string {
  const div = getAccountDivision(account);
  if (div) return `Div ${div}`;
  return account?.semester || 'Current';
}

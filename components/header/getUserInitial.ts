export function getUserInitial(email?: string): string {
  return email?.charAt(0).toUpperCase() || 'U';
}

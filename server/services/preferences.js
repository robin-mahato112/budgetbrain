// Each account owns its preferences. Merge defaults on read so existing accounts
// automatically receive new non-sensitive settings after a deployment.
export const defaultPreferences = Object.freeze({
  currency: 'AUD',
  paydayCadence: 'weekly',
  defaultPayday: 'Friday',
  timezone: 'Australia/Sydney',
  weekStart: 'Monday',
  lowSafeAlert: true,
  recoveryAlert: true,
  paydayReminder: true,
  billDueReminder: true,
  dataOutdatedReminder: true,
  allowAiFinancialSummary: false,
  includeUploadedDocumentsInAi: false,
});

export function preferencesFor(user) {
  return { ...defaultPreferences, ...user?.preferences };
}

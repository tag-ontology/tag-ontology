// Checks on parsed JSON, shared inside the package and not exported from it.
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
export const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
// Tag and text comparison: case-insensitive and NFC-normalized, so macOS NFD Korean/accented names match NFC.
export const fold = (text: string): string => text.normalize('NFC').toLowerCase();

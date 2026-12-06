/** Set per build; the default reaches a local API from web and the iOS simulator. */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

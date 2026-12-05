import { AVATARS } from './catalog.ts';

export const MAX_CUSTOM_AVATAR_LEN = 180_000;
export const CUSTOM_AVATAR_DATA_URL_REGEX = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

export function isCustomAvatarDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_CUSTOM_AVATAR_LEN &&
    CUSTOM_AVATAR_DATA_URL_REGEX.test(value)
  );
}

export function isValidPresetAvatarId(value: unknown): value is string {
  return typeof value === 'string' && AVATARS.some((a) => a.id === value);
}

export function isValidAvatarId(value: unknown): value is string {
  return isValidPresetAvatarId(value) || isCustomAvatarDataUrl(value);
}

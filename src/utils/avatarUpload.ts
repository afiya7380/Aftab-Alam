import { isCustomAvatarDataUrl, MAX_CUSTOM_AVATAR_LEN } from '../shared/avatar.ts';

const MAX_INPUT_FILE_BYTES = 15 * 1024 * 1024; // 15 MB raw gallery photo cap before resize
const TARGET_AVATAR_PX = 256;

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read that image file. Please choose a JPG, PNG, or WebP photo.'));
    };
    img.src = objectUrl;
  });
}

/**
 * Loads a user-selected gallery image, center-crops it to a 256x256 square,
 * strips camera EXIF metadata by re-encoding on canvas, and compresses it to a
 * compact WebP/JPEG data URL safe for SQLite and live room sync.
 */
export async function processGalleryAvatarFile(file: File): Promise<string> {
  if (!file) {
    throw new Error('No image selected.');
  }

  const lowerName = file.name.toLowerCase();
  if (file.type === 'image/svg+xml' || lowerName.endsWith('.svg')) {
    throw new Error('SVG files are not supported. Please select a photo (JPG, PNG, or WebP).');
  }

  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image from your gallery.');
  }

  if (file.size > MAX_INPUT_FILE_BYTES) {
    throw new Error('Image is too large (max 15 MB). Please pick a smaller photo.');
  }

  const img = await loadImageFromFile(file);
  if (!img.naturalWidth || !img.naturalHeight) {
    throw new Error('Selected image appears empty or corrupted.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = TARGET_AVATAR_PX;
  canvas.height = TARGET_AVATAR_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize image processor in this browser.');
  }

  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const sx = Math.floor((img.naturalWidth - side) / 2);
  const sy = Math.floor((img.naturalHeight - side) / 2);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, side, side, 0, 0, TARGET_AVATAR_PX, TARGET_AVATAR_PX);

  let dataUrl = canvas.toDataURL('image/webp', 0.85);
  if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > MAX_CUSTOM_AVATAR_LEN - 15_000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  }
  if (dataUrl.length > MAX_CUSTOM_AVATAR_LEN - 10_000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.7);
  }

  if (!isCustomAvatarDataUrl(dataUrl)) {
    throw new Error('Processed photo exceeded maximum size or unsupported format.');
  }

  return dataUrl;
}

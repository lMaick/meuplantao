import { writePreference } from "./store";

/**
 * Foto do perfil: fica só neste aparelho, reduzida a 192x192 (cerca de 15 KB).
 * Não vai para o servidor nem para outros aparelhos.
 */
export const PROFILE_PHOTO_KEY = "meuplantao:foto";
export const PROFILE_PHOTO_SIZE = 192;
export const PROFILE_PHOTO_MAX_BYTES = 8 * 1024 * 1024;

export function isAcceptedPhoto(file: { type: string; size: number }): boolean {
  return /^image\/(jpeg|png|webp|heic|heif|gif)$/.test(file.type) && file.size > 0 && file.size <= PROFILE_PHOTO_MAX_BYTES;
}

/** Recorte quadrado central: devolve a origem (sx, sy, lado) dentro da imagem. */
export function centerSquare(width: number, height: number): { sx: number; sy: number; side: number } {
  const side = Math.min(width, height);
  return { sx: Math.round((width - side) / 2), sy: Math.round((height - side) / 2), side };
}

/** Reduz a foto escolhida para um quadrado pequeno em JPEG (data URL). */
export async function resizePhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Não foi possível abrir essa imagem."));
      img.src = url;
    });
    const { sx, sy, side } = centerSquare(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = PROFILE_PHOTO_SIZE;
    canvas.height = PROFILE_PHOTO_SIZE;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Não foi possível preparar a imagem.");
    context.drawImage(image, sx, sy, side, side, 0, 0, PROFILE_PHOTO_SIZE, PROFILE_PHOTO_SIZE);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function saveProfilePhoto(dataUrl: string | null): boolean {
  if (dataUrl !== null && !dataUrl.startsWith("data:image/")) return false;
  return writePreference(PROFILE_PHOTO_KEY, dataUrl);
}

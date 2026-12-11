// Photos and frames stay on this device. Load the decoder only when requested.
let decoder: Promise<typeof import("jsqr")> | undefined;
export async function decodeQrFrame(
  source: CanvasImageSource,
  width: number,
  height: number,
) {
  if (!width || !height) return "";
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1280 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context)
    throw new Error("Thiết bị chưa đọc được ảnh. Hãy nhập mã đơn bên dưới.");
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  decoder ??= import("jsqr");
  const { default: jsQR } = await decoder.catch((error) => {
    decoder = undefined;
    throw error;
  });
  return jsQR(pixels.data, pixels.width, pixels.height)?.data?.trim() ?? "";
}

export async function decodeQrPhoto(file: File) {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file).catch(() => {
      throw new Error("Không đọc được ảnh này. Hãy thử ảnh PNG/JPEG rõ nét hoặc nhập mã.");
    });
    try {
      return await decodeQrFrame(bitmap, bitmap.width, bitmap.height);
    } finally {
      bitmap.close();
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () =>
        reject(
          new Error(
            "Không đọc được ảnh này. Hãy thử ảnh PNG/JPEG rõ nét hoặc nhập mã.",
          ),
        );
      image.src = url;
    });
    return await decodeQrFrame(image, image.naturalWidth, image.naturalHeight);
  } finally {
    URL.revokeObjectURL(url);
  }
}

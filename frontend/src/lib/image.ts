/**
 * Shrinks a phone photo before upload (low-data friendly): max 1280px on the long side, JPEG 70%.
 * A 6 MB camera photo becomes roughly 150 to 300 KB. PDFs and anything that is not an image pass through unchanged.
 */
export async function compressImage(file: File, maxSide = 1280, quality = 0.7): Promise<Blob> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file; // some formats (e.g. HEIC) cannot be decoded here; send the original
  }
}

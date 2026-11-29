/**
 * Shrinks a phone photo before it is saved in this browser.
 */
export async function shrinkPhoto(file: File): Promise<string> {
  const image = await loadImage(file);
  const maxSide = 960;
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This phone could not read that photo.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  let quality = 0.7;
  let url = canvas.toDataURL("image/jpeg", quality);
  while (url.length > 500_000 && quality > 0.4) {
    quality -= 0.15;
    url = canvas.toDataURL("image/jpeg", quality);
  }
  if (url.length > 700_000) throw new Error("That photo is too large to save on this phone. Try another one.");
  return url;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This phone could not read that photo."));
    };
    image.src = url;
  });
}

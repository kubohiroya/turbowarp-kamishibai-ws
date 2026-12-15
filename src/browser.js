export function download(blob, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

export async function rasterize(url, size = 720, transparent = false) {
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  if (!transparent) context.fillRect(0, 0, size, size);
  const scale = Math.min(size / (image.naturalWidth || size), size / (image.naturalHeight || size));
  const width = (image.naturalWidth || size) * scale;
  const height = (image.naturalHeight || size) * scale;
  context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('画像を作れませんでした。'))),
      'image/png',
    ),
  );
}

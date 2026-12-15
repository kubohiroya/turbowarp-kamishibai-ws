// 取り込んだ絵をコスチュームの正方形へ配置する計算と、緑背景の透過処理。DOMに依存しない。

/**
 * 回転中心（pivot）が書き出し画像の中央に来るよう、配置を計算する。
 * @param {{imageWidth: number, imageHeight: number, canvasSize: number,
 *   adjust: {offsetX: number, offsetY: number, scale: number, padding: number, pivotX: number, pivotY: number}}} input
 * @returns {{preview: {dx:number, dy:number, dw:number, dh:number}, export: {dx:number, dy:number, dw:number, dh:number}}}
 */
export function computeImageLayout({imageWidth, imageHeight, canvasSize, adjust}) {
  if (!(imageWidth > 0 && imageHeight > 0)) throw new Error('画像の大きさを読み取れませんでした。');
  const box = Math.max(1, canvasSize - adjust.padding * 2);
  const fit = Math.min(box / imageWidth, box / imageHeight) * adjust.scale;
  const dw = imageWidth * fit;
  const dh = imageHeight * fit;
  const dx = (canvasSize - dw) / 2 + adjust.offsetX;
  const dy = (canvasSize - dh) / 2 + adjust.offsetY;
  const shiftX = canvasSize / 2 - adjust.pivotX;
  const shiftY = canvasSize / 2 - adjust.pivotY;
  return {
    preview: {dx, dy, dw, dh},
    export: {dx: dx + shiftX, dy: dy + shiftY, dw, dh},
  };
}

/**
 * RGBA配列のうち、指定色に近い画素を透明にする（その場で書き換える）。
 * @param {Uint8ClampedArray} data
 * @param {{key?: [number, number, number], tolerance: number}} options tolerance は0〜255
 * @returns {number} 透明にした画素数
 */
export function applyChromaKey(data, {key = [0, 255, 0], tolerance}) {
  const limit = tolerance * tolerance * 3;
  const soft = limit * 1.6;
  let cleared = 0;
  for (let index = 0; index < data.length; index += 4) {
    const dr = data[index] - key[0];
    const dg = data[index + 1] - key[1];
    const db = data[index + 2] - key[2];
    const distance = dr * dr + dg * dg + db * db;
    if (distance <= limit) {
      data[index + 3] = 0;
      cleared += 1;
    } else if (distance <= soft) {
      data[index + 3] = Math.round((data[index + 3] * (distance - limit)) / (soft - limit));
    }
  }
  return cleared;
}

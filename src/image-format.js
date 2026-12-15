// 取り込み画像の形式検証。拡張子やMIMEではなく先頭のマジックバイトで判定する。

/** @typedef {'image/png'|'image/jpeg'|'image/webp'} ImageMime */

/**
 * @param {Uint8Array} bytes 先頭12バイト以上
 * @returns {ImageMime|null}
 */
export function detectImageFormat(bytes) {
  if (!(bytes instanceof Uint8Array)) return null;
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((value, index) => bytes[index] === value)) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'image/jpeg';
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP')
    return 'image/webp';
  return null;
}

function ascii(bytes, start, end) {
  return String.fromCharCode(...bytes.subarray(start, end));
}

/**
 * ファイル（Blob互換）を検証する。成功時は判定した形式、失敗時は日本語のメッセージを返す。
 * @param {{size:number, name?:string, slice(start:number,end:number):{arrayBuffer():Promise<ArrayBuffer>}}} file
 * @param {{maxBytes:number}} options
 * @returns {Promise<{ok:true, mime:ImageMime} | {ok:false, message:string}>}
 */
export async function validateImageFile(file, {maxBytes}) {
  if (!file || typeof file.size !== 'number') {
    return {ok: false, message: '画像ファイルを選んでください。'};
  }
  if (file.size === 0) {
    return {ok: false, message: 'ファイルが空です。保存し直した画像を選んでください。'};
  }
  if (file.size > maxBytes) {
    const limit = Math.round(maxBytes / 1024 / 1024);
    return {ok: false, message: `画像が大きすぎます（${limit}MBまで）。小さく保存し直してください。`};
  }
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const mime = detectImageFormat(head);
  if (!mime) {
    return {
      ok: false,
      message:
        'PNG・JPEG・WebPの画像ではありません。Copilotで作った画像を「画像として保存」してから選んでください。',
    };
  }
  return {ok: true, mime};
}

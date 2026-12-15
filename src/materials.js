async function sha256Hex(buffer) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function fetchVerifiedFile(entry, baseUrl, fetchImpl = fetch) {
  let file;
  try {
    file = await fetchImpl(new URL(entry.path, baseUrl));
  } catch {
    throw new Error('作品の材料を読み込めませんでした。回線を確かめて「もう一度」を押してください。');
  }
  if (!file.ok)
    throw new Error(`作品の材料（${entry.path}）を読み込めませんでした（HTTP ${file.status}）。`);
  const buffer = await file.arrayBuffer();
  if (buffer.byteLength !== entry.size || (await sha256Hex(buffer)) !== entry.sha256) {
    throw new Error(`作品の材料（${entry.path}）が壊れています。ページを読み込み直してください。`);
  }
  return new Uint8Array(buffer);
}

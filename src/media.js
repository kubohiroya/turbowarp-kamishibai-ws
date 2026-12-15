// カメラ・マイクの取得と確実な停止。Teachable Machine（別タブ）とカメラを取り合わないよう、
// このポータルで開いたストリームは確認が終わったら必ず止める。映像は保存も送信もしない。

/** @type {Set<MediaStream>} */
const active = new Set();

/** @param {MediaStreamConstraints} constraints */
export async function openMedia(constraints) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(
      'このブラウザではカメラを使えません。Chrome・Edge・Safariの最新版で開いてください。',
    );
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    active.add(stream);
    return stream;
  } catch (error) {
    const name = /** @type {any} */ (error)?.name;
    if (name === 'NotAllowedError')
      throw new Error(
        'カメラの使用が許可されていません。アドレスバーのカメラのアイコンから「許可」にしてください。',
      );
    if (name === 'NotFoundError')
      throw new Error('カメラが見つかりません。カメラがつながっているか確かめてください。');
    if (name === 'NotReadableError')
      throw new Error(
        'カメラを他のアプリやタブが使っています。Teachable Machineやビデオ会議のタブを閉じてから試してください。',
      );
    throw new Error('カメラを開けませんでした。');
  }
}

/** 再生ページ（試演の iframe）の作品が開いたストリームも、ここで止める対象に加える。 @param {MediaStream} stream */
export function trackMedia(stream) {
  active.add(stream);
}

/** @param {MediaStream} stream */
export function stopMedia(stream) {
  for (const track of stream.getTracks()) track.stop();
  active.delete(stream);
}

export function stopAllMedia() {
  for (const stream of [...active]) stopMedia(stream);
}

export function activeMediaCount() {
  return active.size;
}

let installed = false;
/** ページを離れる・隠れるときにカメラを止める。 */
export function installMediaGuards() {
  if (installed) return;
  installed = true;
  window.addEventListener('pagehide', stopAllMedia);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') stopAllMedia();
  });
}

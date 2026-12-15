import {trackMedia, stopMedia} from './media.js';
import {abortError, untilAborted} from './worker.js';

function waitForPlayer(iframe, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const check = () => {
      if (signal?.aborted) return reject(abortError());
      try {
        const view = /** @type {any} */ (iframe.contentWindow);
        const documentElement = iframe.contentDocument;
        const error = documentElement?.getElementById('error');
        if (error && !error.hidden)
          return reject(new Error('再生ページでエラーが起きました。ページを読み込み直してください。'));
        const loading = documentElement?.getElementById('loading');
        if (view?.Scratch?.vm && loading && loading.hidden) return resolve(view);
      } catch {
        return reject(new Error('再生ページを開けませんでした。'));
      }
      if (performance.now() - started > timeoutMs)
        return reject(
          new Error('再生ページの準備が終わりませんでした。回線を確かめてもう一度試してください。'),
        );
      setTimeout(check, 100);
    };
    check();
  });
}

export async function playSb3({
  container,
  sb3,
  signal,
  playerUrl,
  timeoutMs = 60000,
  title,
  description,
  classPrefix = 'workshop-player',
}) {
  if (signal?.aborted) throw abortError();
  const caption = document.createElement('p');
  caption.className = classPrefix + '__caption';
  caption.textContent = description;
  const iframe = document.createElement('iframe');
  iframe.className = classPrefix + '__frame';
  iframe.title = title;
  iframe.allow = 'camera; autoplay; fullscreen';
  iframe.dataset.testid = 'player-frame';
  iframe.src = playerUrl;
  container.replaceChildren(caption, iframe);
  container.dataset.state = 'loading';

  /** @type {Set<MediaStream>} */
  const streams = new Set();
  let stopped = false;
  let vm = null;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    signal?.removeEventListener('abort', stop);
    try {
      vm?.stopAll();
      vm?.runtime?.ioDevices?.video?.disableVideo?.();
    } catch {
      // 再生ページがすでに閉じていても、カメラは下で止める。
    }
    for (const stream of streams) stopMedia(stream);
    streams.clear();
    iframe.src = 'about:blank';
    container.replaceChildren();
    delete container.dataset.state;
  };
  signal?.addEventListener('abort', stop, {once: true});
  try {
    const view = await waitForPlayer(iframe, timeoutMs, signal);
    if (stopped) return {stop};
    // 作品がカメラを開いたら、ポータルのカメラと同じく記録し、工程を離れるとき・ページが隠れるときに止める。
    const media = view.navigator.mediaDevices;
    if (media?.getUserMedia) {
      const open = media.getUserMedia.bind(media);
      media.getUserMedia = async (constraints) => {
        const stream = await open(constraints);
        if (stopped || document.hidden) {
          for (const track of stream.getTracks()) track.stop();
        } else {
          streams.add(stream);
          trackMedia(stream);
        }
        return stream;
      };
    }
    vm = view.Scratch.vm;
    // 再生ページの VM は自分の realm の ArrayBuffer しか作品として認めないので、iframe 側で作って写す。
    const buffer = new view.ArrayBuffer(sb3.byteLength);
    new view.Uint8Array(buffer).set(sb3);
    await untilAborted(vm.loadProject(buffer), signal);
    if (stopped) return {stop};
    vm.greenFlag();
    container.dataset.state = 'playing';
    iframe.focus();
  } catch (error) {
    stop();
    if (signal?.aborted) throw abortError();
    console.error(error);
    throw error instanceof Error && /[ぁ-んァ-ン]/u.test(error.message)
      ? error
      : new Error('作品を再生できませんでした。「作り直す」を押してからもう一度試してください。');
  }
  return {stop};
}

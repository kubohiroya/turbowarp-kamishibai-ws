// stick-figure-draw 埋め込み postMessage 契約 v1 の親側アダプター。
// 子（iframe）の実装は stick-figure-draw#1。親はこのモジュール以外から postMessage しない。

export const PROTOCOL = 'stick-figure-draw';
export const PROTOCOL_VERSION = 1;
const CHILD_TYPES = new Set(['ready', 'exported', 'confirm', 'state', 'error']);

/**
 * 子が返す error.code と参加者向けの説明。
 * @type {Readonly<Record<string, string>>}
 */
export const ERROR_MESSAGES = Object.freeze({
  'invalid-message': '棒人間エディタとのやり取りに失敗しました。ページを読み直してください。',
  'invalid-slot': 'ポーズの番号が正しくありません。ページを読み直してください。',
  'invalid-state': '保存していたポーズを読み込めませんでした。',
  'export-failed': '棒人間の画像を作れませんでした。もう一度押してください。',
  'invalid-ws':
    'このPCに棒人間を保存できない設定です。スタッフに知らせてください（描くことはできます）。',
});

/** @param {{code?: unknown, message?: unknown}} payload */
export function describeChildError(payload) {
  const code = typeof payload?.code === 'string' ? payload.code : '';
  return ERROR_MESSAGES[code] ?? `棒人間エディタでエラーが起きました（${code || '不明'}）。`;
}

/**
 * 契約v1の state（{current, poses[]}）か確かめる。slot・current は1はじまり。
 * @param {unknown} state
 * @returns {state is {current: number, poses: Array<Record<string, unknown>>}}
 */
export function isStickState(state) {
  if (!state || typeof state !== 'object') return false;
  const {current, poses} = /** @type {Record<string, any>} */ (state);
  return (
    Array.isArray(poses) &&
    poses.length >= 1 &&
    poses.length <= 4 &&
    poses.every(
      (pose) => pose && typeof pose === 'object' && Number.isFinite(pose.x) && Number.isFinite(pose.y),
    ) &&
    Number.isInteger(current) &&
    current >= 1 &&
    current <= poses.length
  );
}

/**
 * @param {string} base 同梱した stick-figure-draw の index.html（絶対URL）
 * @param {{parentOrigin: string, slots?: number, ws?: string}} options
 */
export function buildEmbedUrl(base, {parentOrigin, slots = 1, ws}) {
  if (!parentOrigin || parentOrigin === '*' || parentOrigin === 'null') {
    throw new Error('親ページのoriginを特定できません。');
  }
  const url = new URL(base);
  url.searchParams.set('embed', '1');
  url.searchParams.set('slots', String(slots));
  url.searchParams.set('parentOrigin', parentOrigin);
  if (ws) url.searchParams.set('ws', ws);
  return url.href;
}

/**
 * 子からのメッセージを検証する。対象外・不正なものは null（黙って破棄）。
 * @param {{origin: string, source: unknown, data: unknown}} event
 * @param {{childWindow: unknown, childOrigin: string}} expected
 */
export function parseChildMessage(event, {childWindow, childOrigin}) {
  if (event.origin !== childOrigin || event.source !== childWindow) return null;
  const data = /** @type {Record<string, any>} */ (event.data);
  if (!data || typeof data !== 'object') return null;
  if (data.protocol !== PROTOCOL || data.version !== PROTOCOL_VERSION) return null;
  if (typeof data.type !== 'string' || !CHILD_TYPES.has(data.type)) return null;
  if (data.requestId !== undefined && typeof data.requestId !== 'string') return null;
  const payload = data.payload && typeof data.payload === 'object' ? data.payload : {};
  if (
    (data.type === 'exported' || data.type === 'confirm') &&
    (!isPngBlob(payload.png) || !isSlot(payload.slot))
  )
    return null;
  if (data.type === 'state' && !isStickState(payload.state)) return null;
  return {type: data.type, requestId: data.requestId, payload};
}

function isSlot(value) {
  return Number.isInteger(value) && value >= 1 && value <= 4;
}

function isPngBlob(value) {
  return (
    typeof Blob !== 'undefined' && value instanceof Blob && value.type === 'image/png' && value.size > 0
  );
}

let sequence = 0;
export function createRequestId() {
  sequence += 1;
  return `stick-${Date.now().toString(36)}-${sequence}`;
}

/**
 * iframe と契約1でやり取りする。
 */
export class StickFigureBridge {
  /**
   * @param {HTMLIFrameElement} iframe src設定済み
   * @param {{timeoutMs?: number, onConfirm?: (result: {slot:number, png: Blob}) => void, onError?: (error: {code:string, message:string}) => void}} [options]
   */
  constructor(iframe, {timeoutMs = 8000, onConfirm, onError} = {}) {
    this.iframe = iframe;
    this.childOrigin = new URL(iframe.src).origin;
    this.timeoutMs = timeoutMs;
    this.onConfirm = onConfirm;
    this.onError = onError;
    /** @type {Map<string, {resolve: Function, reject: Function, timer: any}>} */
    this.pending = new Map();
    this.capabilities = [];
    this.ready = new Promise((resolve, reject) => {
      this.resolveReady = resolve;
      this.readyTimer = setTimeout(
        () => reject(new Error('棒人間エディタが応答しません。ページを読み直してください。')),
        timeoutMs,
      );
    });
    this.ready.catch(() => {});
    this.listener = (event) => this.handle(event);
    window.addEventListener('message', this.listener);
  }

  handle(event) {
    const message = parseChildMessage(event, {
      childWindow: this.iframe.contentWindow,
      childOrigin: this.childOrigin,
    });
    if (!message) return;
    if (message.type === 'ready') {
      clearTimeout(this.readyTimer);
      this.capabilities = Array.isArray(message.payload.capabilities)
        ? message.payload.capabilities
        : [];
      this.resolveReady(message.payload);
      return;
    }
    if (message.type === 'confirm') {
      this.onConfirm?.({slot: message.payload.slot, png: message.payload.png});
      return;
    }
    const pending = message.requestId ? this.pending.get(message.requestId) : undefined;
    if (!pending) {
      if (message.type === 'error')
        this.onError?.({
          code: String(message.payload.code ?? ''),
          message: describeChildError(message.payload),
        });
      return;
    }
    this.pending.delete(message.requestId);
    clearTimeout(pending.timer);
    if (message.type === 'error') {
      const error = new Error(describeChildError(message.payload));
      /** @type {any} */ (error).code = message.payload.code;
      pending.reject(error);
    } else {
      pending.resolve(message.payload);
    }
  }

  async request(type, payload) {
    await this.ready;
    const requestId = createRequestId();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error('棒人間エディタが応答しません。もう一度押してください。'));
      }, this.timeoutMs);
      this.pending.set(requestId, {resolve, reject, timer});
      this.iframe.contentWindow?.postMessage(
        {protocol: PROTOCOL, version: PROTOCOL_VERSION, type, requestId, ...(payload ? {payload} : {})},
        this.childOrigin,
      );
    });
  }

  /**
   * @param {number} [slot] 1はじまり
   * @returns {Promise<{slot:number, png: Blob, width:number, height:number}>}
   */
  exportPng(slot = 1) {
    return this.request('export', {slot});
  }
  getState() {
    return this.request('get-state');
  }
  setState(state) {
    return this.request('set-state', {state});
  }
  reset() {
    return this.request('reset');
  }

  dispose() {
    window.removeEventListener('message', this.listener);
    clearTimeout(this.readyTimer);
    for (const {reject, timer} of this.pending.values()) {
      clearTimeout(timer);
      reject(new Error('棒人間エディタを閉じました。'));
    }
    this.pending.clear();
  }
}

export function fitFrameToContent(iframe) {
  let body;
  try {
    body = iframe.contentDocument?.body;
  } catch {
    return;
  }
  if (!body) return;
  const fit = () => {
    // エディタは html/body/main を高さ100%に固定し main の中でスクロールするので、
    // main の子の「本来の下端」（スクロール量と子の scrollHeight を足したもの）で測る。
    const main = body.querySelector('main') ?? body;
    const bottoms = [...main.children].map(
      (child) => child.getBoundingClientRect().top + main.scrollTop + child.scrollHeight,
    );
    const height = Math.ceil(
      Math.max(0, ...bottoms) + parseFloat(getComputedStyle(main).paddingBottom || '0') + 2,
    );
    if (height > 2) iframe.style.height = `${height}px`;
  };
  new ResizeObserver(fit).observe(body);
  fit();
}

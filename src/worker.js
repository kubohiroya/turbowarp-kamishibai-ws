export function abortError() {
  return new DOMException('中止しました。', 'AbortError');
}

export function untilAborted(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, {once: true});
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

export function buildInWorker({workerUrl, materials, request, buildError}) {
  const {signal, ...message} = request;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const worker = new Worker(workerUrl, {type: 'module', name: 'workshop-sb3'});
    const finish = () => {
      signal?.removeEventListener('abort', onAbort);
      worker.terminate();
    };
    const onAbort = () => {
      finish();
      reject(abortError());
    };
    signal?.addEventListener('abort', onAbort, {once: true});
    worker.onmessage = (event) => {
      finish();
      const data = event.data;
      if (data?.ok) resolve(data.bytes);
      else
        reject(
          buildError(
            data?.error ?? {name: 'Error', message: '', code: null, stage: null, diagnostics: null},
          ),
        );
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      finish();
      reject(
        new Error(
          'このブラウザでは作品をつくる処理を始められませんでした。Chrome・Edgeの最新版で開き直してください。',
        ),
      );
    };
    worker.onmessageerror = () => {
      finish();
      reject(new Error('作品を受け取れませんでした。もう一度試してください。'));
    };
    try {
      worker.postMessage({materials, request: message});
    } catch (error) {
      finish();
      reject(error);
    }
  });
}

/** Transfer just the output bytes and keep errors serializable. */
export function createBuildHandler(build, describeError, post) {
  return async ({data}) => {
    const started = performance.now();
    try {
      const result = await build(data);
      const bytes =
        result.bytes.byteOffset === 0 && result.bytes.byteLength === result.bytes.buffer.byteLength
          ? result.bytes
          : result.bytes.slice();
      post({ok: true, bytes, summary: result.summary, milliseconds: performance.now() - started}, [
        bytes.buffer,
      ]);
    } catch (error) {
      post({ok: false, error: describeError(error)});
    }
  };
}

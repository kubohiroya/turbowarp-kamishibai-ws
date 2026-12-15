export const PROJECT_ROOT = '/project';

export class WorkshopBuildError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.name = 'WorkshopBuildError';
    this.code = code;
  }
}

function isProjectPath(name) {
  return (
    typeof name === 'string' &&
    name !== '' &&
    !name.startsWith('/') &&
    !name.includes('\\') &&
    name.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

export function projectFiles(...groups) {
  /** @type {Record<string, string | Uint8Array>} */
  const files = {};
  const add = (name, contents) => {
    if (!isProjectPath(name))
      throw new WorkshopBuildError('WS-PROJECT-FILE', `プロジェクトに置けないファイル名です: ${name}`);
    const key = `${PROJECT_ROOT}/${name}`;
    if (Object.hasOwn(files, key))
      throw new WorkshopBuildError('WS-PROJECT-FILE', `同じ名前のファイルが2つあります: ${name}`);
    files[key] = contents;
  };
  for (const group of groups) {
    for (const [name, contents] of Object.entries(group)) add(name, contents);
  }
  return files;
}

export function buildOptions(app, {baseSb3Bytes, entryPath, runtimeExtensionSource, files}) {
  const limits = app.dsl4BuildDefaultLimits;
  return {
    baseSb3Bytes,
    projectRoot: PROJECT_ROOT,
    sourceManifest: app.validateDsl4ExternalSourceManifest({
      formatVersion: 1,
      mode: 'external',
      sourceId: 'main',
      path: entryPath,
    }),
    sourceFrontend: app.createDsl4ProductionSourceFrontend(app.dsl4Schema, {
      actionMacrosEnabled: false,
      narrativeControlEnabled: true,
      localizedStoryEnabled: false,
      limits: {maxCanonicalSourceBytes: limits.maxSourceBytes},
    }),
    controlProfile: 'production',
    channel: 'bundled',
    ...limits,
    featureFlags: {dsl4NarrativeControl: true, dsl4ActionMacros: false},
    historyNavigationAvailable: true,
    replaceExisting: true,
    embeddedSourceDocuments: true,
    runtimeExtensionSource,
    poseNetBundle: async ({network}) => {
      if (network === 'forbidden')
        throw new WorkshopBuildError(
          'WS-NETWORK',
          'ネットワークを使わない作品はブラウザでは作れません。',
        );
      return app.createDsl4PoseNetRemoteDescriptor();
    },
    fileSystem: app.createDsl4MemoryFileSystem(files),
  };
}

export function describeBuildError(error) {
  const failure = typeof error === 'object' && error !== null ? /** @type {any} */ (error) : {};
  let diagnostics = null;
  if (Array.isArray(failure.diagnostics)) {
    try {
      diagnostics = JSON.parse(JSON.stringify(failure.diagnostics));
    } catch {
      diagnostics = null;
    }
  }
  return {
    name: typeof failure.name === 'string' ? failure.name : 'Error',
    message: typeof failure.message === 'string' ? failure.message : String(error),
    code: typeof failure.code === 'string' ? failure.code : null,
    stage: typeof failure.stage === 'string' ? failure.stage : null,
    diagnostics,
  };
}

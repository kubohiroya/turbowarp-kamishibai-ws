# TurboWarp紙芝居のワークショップ共通処理

紙芝居をブラウザーで作り、試すための ES モジュールです。作品側が台本、画像、授業の進め方と画面を用意します。SB3 の生成には [App のブラウザー API](https://github.com/kubohiroya/turbowarp-kamishibai-app) を渡します。

## 使い方

このリポジトリの検証済みコミットを依存に固定します。パッケージ名は `@kubohiroya/turbowarp-kamishibai-ws` です。npm レジストリへの公開は不要です。バンドラーを使うか、配布時に `src/` のモジュールを相対パスを保って同じサイトに配置してください。Worker からも同じファイルを参照します。

```js
import {createWorkshopStore} from '@kubohiroya/turbowarp-kamishibai-ws/store.js';
import {projectFiles, buildOptions} from '@kubohiroya/turbowarp-kamishibai-ws/sb3-build.js';

const {store} = createWorkshopStore('my-workshop');
const files = projectFiles({'main.k4.yml': scriptText}, assets);
const {bytes} = await app.buildDsl4RuntimeComponent(
  buildOptions(app, {
    entryPath: 'main.k4.yml',
    baseSb3Bytes,
    runtimeExtensionSource,
    files,
  }),
);
```

`assets` は作品内の相対パスから画像などのバイト列への対応表です。保存名は同じオリジン内の作品ごとに分け、既存の教材を移行するときは以前の名前を引き継ぎます。

| モジュール                                | 役割                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------- |
| `image-format`、`image-layout`、`browser` | 画像形式・容量の検査、配置、背景透過、PNG 変換、ダウンロード                    |
| `stick-figure-bridge`                     | 棒人間エディターの埋め込みと送信元・メッセージの検証                            |
| `model-url`、`media`                      | 許可ホストと必要クラスを指定したポーズモデルの検証、カメラの解放                |
| `store`                                   | 作品ごとの IndexedDB への保存と復元                                             |
| `materials`、`sb3-build`                  | 素材のサイズ・SHA-256 の照合、メモリ上のプロジェクトと DSL 4.0 ビルド設定の生成 |
| `worker`、`player`                        | 生成の中止・結果転送と、同一オリジンの Packager 版プレイヤーでの再生・停止      |

作品ごとの台本変換関数や依頼文、許可するモデル配信元、必要なクラス、カメラ使用の案内は呼び出し側が管理します。現行のビルド設定は再生用コードを埋め込む Standard 作品向けです。

## 検証と出典

Node.js 26 で `node --test` を実行します。追加のパッケージは不要です。
[真間の手児奈の40分ワークショップ](https://github.com/kubohiroya/turbowarp-kamishibai-samples-tekona/tree/cbda2c5741e73457452533fa422bbf577fcf3728/site/ws40/js) の実装とテストをもとにしています。ライセンスは [MPL-2.0](LICENSE) です。

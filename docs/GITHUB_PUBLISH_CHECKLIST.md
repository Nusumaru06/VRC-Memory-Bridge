# GitHub公開前チェックリスト

1. **元のZIPを丸ごと公開しない。** 今回の元ZIPには `.env`、`config.json`、`upload_history.json`、`node_modules` が存在していました。公開用ZIPでは除外済みです。
2. READMEの情報と実装を突き合わせる。共有アルバム用SQLは未同梱です。
3. ソースコード内のURL・公開キー・認証情報・氏名・実写真がないことを確認する。GitHubのSecret scanningにも頼り切らない。
4. 個人写真を含まない、権利上公開できるスクリーンショットのみ `docs/` に追加する。
5. GitHub Desktopでこの公開用フォルダから新規リポジトリを作り、**まずPrivate** にPublish。Files changedで不要ファイルがないことを確認してからPublicへ変更。
6. 実運用のプロジェクト、認証情報、履歴ファイルは移動・削除しない。すでに秘密鍵をGitHubへ送った場合は除外だけでなくローテーションが必要。
7. README内の機能は「実装済み」と「計画中」を区別する。古いバージョンの開発履歴をコミット日時で再現したかのように見せない。
8. テスト実行: `python -m unittest discover -s tests -v`。モバイルの型チェック: `cd mobile && npm ci && npm run typecheck`。

**補足:** `.gitignore` は未追跡ファイルを無視するだけで、コミット済みの機密情報を削除しません。

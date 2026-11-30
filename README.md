# VRC Memory Bridge 📸

**VRChatのPCスクリーンショットをスマホで閲覧・整理・共有する個人開発プロジェクト。**

Windowsの写真フォルダを監視するPythonアップローダー、Expo / React Nativeのモバイルアプリ、Supabaseの認証・データ管理で構成しています。現在は友人間のクローズドテスト段階です。

> **公開について**: このリポジトリはソースコードの紹介用です。クラウドサービスやアプリを公開ホスティングしているわけではありません。各自のSupabase設定が必要です。インストーラー・APK・iOS配布ビルドは含みません。

## 主な機能（実装済み）

- Windows PCで写真を自動検出してクラウドへアップロード
- Windows GUIからのログイン・同期状態確認・Windowsログイン時の自動起動
- スマホで写真一覧と月別閲覧、個人アルバム、お気に入り
- 詳細画面の左右スワイプ・上下スワイプ・ピンチズーム
- 招待制共有アルバムの作成、写真追加・閲覧、メンバー管理
- Supabase Authでユーザー単位のログイン

## 技術スタック

| 領域 | 技術 |
| --- | --- |
| モバイル | React Native, Expo, TypeScript |
| Windows同期 | Python, Tkinter, Windows Credential Manager (利用可能な環境) |
| 認証 / DB / 写真保管 | Supabase Auth, PostgreSQL, Supabase Storage |
| アクセス制御 | PostgreSQL Row Level Security (RLS) |

## 構成

```text
mobile/                   # Expoモバイルアプリ
windows/                  # Pythonアップローダー・GUI
supabase/schema.sql       # 個人写真・個人アルバム用初期スキーマ
tests/                    # Windows側テスト
docs/                     # セットアップと公開準備の注意
```

**共有アルバムの追加SQLについて:** アップロードされた最新版ZIPには、既存環境で実行した `shared_albums_v080.sql` が同梱されていません。そのため、この公開用ZIPにも含めていません。共有機能を新しいSupabaseプロジェクトで再現するには、そのSQLを別途復元・監査する必要があります。**`schema.sql` だけでは共有機能は動作しません。**

## セットアップ（開発用）

1. Supabaseプロジェクトを用意し、`supabase/schema.sql` をSQL Editorで実行します。共有機能を使う場合は、上記の追加SQLとRLSポリシーが必要です。
2. `mobile/.env.example` を `mobile/.env` にコピーし、自分のSupabase Project URLと **publishable/anonキー** を入力します。`service_role`キーは絶対に入れません。
3. `cd mobile` で `npm ci` を実行してから `npx expo start --tunnel` で起動します。Expo GoとのSDK互換性に注意してください。
4. Windows版は `windows/config.example.json` を `windows/config.json` にコピーし、Supabase URL・公開キー・VRChat写真フォルダを設定します。Python環境で `python windows/bridge_gui.pyw` を起動します。Windows起動時の自動実行やGUI起動はWindowsの環境・保護設定に左右されます。

## 開発中に工夫した点

- 撮影日時の扱いを改善し、後からコピーした画像でも月別表示できるようにした
- 写真選択・共有画面をサムネイル中心のUIへ変更し、ファイル名を表に出さないようにした
- 個人アルバムと共有アルバムのジェスチャー操作を統一した
- 元のWindows写真は消さず、クラウド側の削除や整理と切り離した

## 今後の計画（**未実装**）

- 写真をWebP等へ変換してアップロード容量を抑える
- 当月・前月・お気に入り・共有中の写真を保持し、それ以外を安全に整理する月次ローテーション
- 写真ストレージの移行と無料枠を超えないための容量制御
- Android配布用ビルド、iPhone向けPWAの検証

## 動作確認とセキュリティ

- モバイルとWindowsでの操作・写真共有は開発者による手元テストを実施していますが、第三者によるセキュリティ監査・全環境での動作保証はありません。
- `mobile/.env`、`windows/config.json`、`windows/upload_history.json`、ローカルの写真やトークンを公開しないでください。
- Supabaseの公開キー自体はクライアント用ですが、設定の流出を避けるため実ファイルは除外しています。RLS設定がアクセス制御の要です。
- クラウドの無料枠・配布条件は変更されるため、実運用前に最新の料金や設定をご確認ください。

## AIを活用した開発について

本プロジェクトでは、ChatGPTを開発支援ツールとして活用しています。

AIを利用して設計案の検討、コードの生成・修正、不具合の原因分析などを行い、実際のWindows PCやiPhoneで動作確認を繰り返しながら開発を進めました。

特に、写真の自動同期、アルバム管理、スワイプ操作の改善、共有機能の実装では、実際に使用して発見した問題をもとに改善方針を決定し、AIを活用して修正と検証を重ねています。

**開発における役割分担**
- **開発者（本人）：** 課題の発見、要件定義、機能・UIの仕様決定、開発環境の構築、実機テスト、改善点の洗い出し
- **AI（ChatGPT）：** 設計支援、コード生成・修正、エラー解析、実装方法の提案

AIが生成したコードも、実際の動作確認や修正を通じて検証し、目的に合うアプリとなるよう開発を進めています。

本プロジェクトを通して、AIを単に利用するだけでなく、課題を具体化して適切な指示を与え、生成された成果物を評価・改善する開発プロセスを経験しました。

## スクリーンショット

VRC Memory Bridge の iPhone（Expo Go）実機画面です。アプリの写真整理・閲覧と、招待制の共有アルバム機能を紹介します。

### 写真の閲覧・整理

<p align="center">
  <img src="docs/screenshots/01-photo-gallery.webp" alt="撮影月ごとに写真を一覧表示" width="230" />
  <img src="docs/screenshots/02-favorites.webp" alt="お気に入り写真の一覧" width="230" />
  <img src="docs/screenshots/04-personal-album.webp" alt="個人アルバム内の写真" width="230" />
</p>

### 共有アルバム

<p align="center">
  <img src="docs/screenshots/05-shared-albums.webp" alt="共有アルバムの一覧" width="230" />
  <img src="docs/screenshots/06-shared-album-management.webp" alt="共有アルバムの管理・招待画面" width="230" />
</p>

### アルバム管理

<p align="center">
  <img src="docs/screenshots/03-album-list.webp" alt="個人アルバム作成と一覧" width="230" />
</p>

> 画面は開発中のバージョンです。スクリーンショットに含まれる写真・アバター等の権利はそれぞれの権利者に帰属します。

## English overview

VRC Memory Bridge is a personal project for syncing VRChat screenshots from a Windows PC to a mobile gallery. It combines a Python Windows uploader, an Expo/React Native client, and Supabase for authentication, private photo storage, and invite-only shared albums. The public source is a development snapshot, not a hosted service or production release.

## License

No license is granted by default. See GitHub's documentation if you wish to permit reuse under a specific open-source license.

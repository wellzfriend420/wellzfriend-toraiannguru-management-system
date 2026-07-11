# 顧客環境セットアップ手順

## 0. 完成する構成

顧客1社につき、次の3点を個別に作成します。

1. Apps Scriptプロジェクト
2. DB用Googleスプレッドシート1個
3. 本番WebアプリURL1個

GitHubをプログラムの正本とし、客先には原則WebアプリURLだけを共有します。

## 1. 前提条件

### 必要なもの

- Googleアカウント：Apps Script、スプレッドシート、Webアプリの所有者用
- Git：GitHubからclone・更新・復旧するために必要
- Node.js 20以降：公式`clasp`の実行に必要
- `@google/clasp`：ローカルとApps Scriptを同期するために必要
- PowerShell：このリポジトリの同期用ファイル作成スクリプトで使用

インストール確認：

```powershell
git --version
node --version
clasp --version
```

`clasp`がない場合：

```powershell
npm install -g @google/clasp
```

### 必要なGoogle権限

- Apps Scriptプロジェクトを作成・編集・デプロイできること
- DBスプレッドシートを作成・所有できること
- Apps Script APIが有効であること
- 顧客担当者のGoogleアカウントを確認できること

所有者アカウントには多要素認証を設定してください。

## 2. GitHubからclone

```powershell
git clone https://github.com/wellzfriend420/wellzfriend-toraiannguru-management-system.git
cd wellzfriend-toraiannguru-management-system
```

状態確認：

```powershell
git status
git log -1 --oneline
```

ローカル試験：

```powershell
node --test
```

## 3. Apps Script環境作成

### 3.1 新規プロジェクト

1. [Apps Script](https://script.google.com/)を開く
2. 「新しいプロジェクト」を選ぶ
3. 顧客を識別できる社内管理用名称を付ける
4. 「プロジェクトの設定」からスクリプトIDをコピーする

### 3.2 clasp設定

```powershell
Copy-Item .clasp.json.example .clasp.json
```

`.clasp.json`の`YOUR_APPS_SCRIPT_ID`をコピーしたスクリプトIDへ置き換えます。`.clasp.json`はGit管理対象外です。

Googleへログイン：

```powershell
clasp login
```

Apps Script APIが無効と表示された場合は、Apps Scriptのユーザー設定でAPIを有効にします。

### 3.3 アップロード用ファイル作成と同期

```powershell
powershell -ExecutionPolicy Bypass -File scripts\prepare-clasp.ps1
clasp status
clasp push
```

`prepare-clasp.ps1`は`gas`と`html`を一時的な`dist`へまとめます。`dist`と環境固有の`.clasp.json`はGitHubへ入りません。
結合試験専用の`*IntegrationTest.gs`は本番アップロード対象から除外されます。

初回はApps Script画面で全ファイルが反映されたことを確認します。

## 4. DBスプレッドシート作成

### 4.1 新規DB

1. Google Driveで空のスプレッドシートを1個作成する
2. 顧客環境を識別できる名称を付ける
3. URL中のスプレッドシートIDを控える
4. Apps Scriptの「プロジェクトの設定」→「スクリプト プロパティ」を開く
5. `SYSTEM_SPREADSHEET_ID`という名前でIDを登録する

IDを`config.gs`やGitHubへ書き込まないでください。

### 4.2 DB初期化

Apps Scriptエディタで`initializeDatabase`を選び、1回だけ実行します。初回はGoogleの権限承認が表示されます。

この処理は全`M_`、`T_`、`A_`、`LOG`シートと汎用初期マスタを作成します。既存業務シートがあるDBでは停止します。

続いて`migratePhase2Schema`を実行します。これは既存DBをPhase2形式へ更新する処理で、再実行しても同名シートを増やしません。

### 4.3 初期マスタ

`initializeDatabase()`が汎用初期マスタを投入します。その後、Webアプリのマスタ管理画面から以下を客先用に登録・確認します。

- 商品、部門、工程
- 取引先、口座
- 従業員、フレーバー

顧客の実名・従業員名・取引先名はDBだけに保存し、GitHubの初期データへ追加しません。

## 5. 権限設定

Apps Scriptのスクリプトプロパティに`AUTH_USERS_JSON`を登録します。

例：

```json
{
  "owner@example.com": "admin",
  "input@example.com": "editor",
  "report@example.com": "viewer"
}
```

実際のメールアドレスをリポジトリへ保存せず、Apps Scriptのスクリプトプロパティだけに設定してください。メールアドレスは小文字で登録します。

|権限|できること|
|---|---|
|admin|全画面閲覧、全業務入力、取消、マスタ編集|
|editor|全画面閲覧、仕入・工程・製造・売上・委託・勤怠・経費等の業務入力。マスタ編集不可|
|viewer|閲覧のみ。登録・更新・取消不可|

客先の日々の入力担当者は通常`editor`、閲覧だけの担当者は`viewer`とします。管理者は最小人数に限定します。

## 6. Webアプリ公開

1. Apps Script右上の「デプロイ」→「新しいデプロイ」
2. 種類で「ウェブアプリ」を選ぶ
3. 説明にリリース番号を記載する
4. 実行ユーザーは「自分（デプロイしたユーザー）」を選ぶ
5. アクセスできるユーザーは、利用するGoogleアカウントだけに限定できる選択肢を使用する
6. 「デプロイ」を実行
7. `/exec`で終わる本番URLを安全な社内台帳へ記録する

客先にDB編集権限を渡さずに入力させるため、Webアプリは所有者権限でDBへ保存します。そのため、客先アカウントで`Session.getActiveUser().getEmail()`が取得でき、`AUTH_USERS_JSON`の認証が通ることを必ず受入試験で確認してください。組織・Google Workspace設定によって外部アカウントのメール取得が制限される場合は、公開前に認証方式の見直しが必要です。

「デプロイをテスト」で発行される`/dev` URLは開発者用です。客先には共有せず、必ずバージョン固定の本番`/exec` URLを使用します。

## 7. 客先共有

### 渡すもの

- 本番WebアプリURL
- 利用するGoogleアカウント
- 操作説明書
- 問い合わせ先

### 渡さないもの

- GitHubリポジトリの編集権限
- Apps Script編集権限・スクリプトID
- DBスプレッドシートの編集権限・ID
- `.clasp.json`、デプロイID
- テスト用`/dev` URL

客先はWebアプリから日々入力し、データはDBスプレッドシートへ保存されます。

## 8. 客先受入テスト

テスト用の商品・担当者・取引先・金額を使用し、次の順に確認します。

1. 仕入：原料在庫、買掛、資金繰り予定
2. 工程：原料減少、加工品増加、歩留まり・工程分析
3. 製造：加工品減少、完成品増加、原価
4. 売上：完成品減少、売掛または入金
5. 委託販売：委託出荷、委託先在庫、販売報告、返品・手数料
6. 勤怠：作業時間、労務費、人別分析
7. 経費：経費原本、買掛または支払、部門別損益
8. 在庫：原料・加工品・完成品・委託先在庫
9. 売掛：請求額、未回収額、入金予定
10. 買掛：仕入・経費の未払額、支払予定
11. 資金繰り：入出金予定と実績
12. 分析：部門別損益、商品別損益、人別分析、工程分析

入力後、対応する`T_`原本と`A_`集計、`LOG`が更新されることを管理者が確認します。

## 9. バックアップと復旧

### DBバックアップ

- 定期的にGoogle Driveの「コピーを作成」で日付付きバックアップを作る
- 月次締め前後と大きな更新前に必ず取得する
- バックアップは顧客ごとのアクセス制限されたフォルダへ保存する
- バックアップにも顧客実データが含まれるためGitHubへ置かない

### GitHubからコードを復旧

```powershell
git clone https://github.com/wellzfriend420/wellzfriend-toraiannguru-management-system.git
cd wellzfriend-toraiannguru-management-system
Copy-Item .clasp.json.example .clasp.json
```

`.clasp.json`へ復旧対象のスクリプトIDを設定後：

```powershell
clasp login
powershell -ExecutionPolicy Bypass -File scripts\prepare-clasp.ps1
clasp status
clasp push
```

`clasp pull`はApps Script側の内容をローカルへ取得します。GitHub原本へ上書きする前に、必ず別フォルダまたは別ブランチで差分確認してください。

`clasp push --force`はApps Script側を強制上書きします。本番で不用意に使用せず、通常は`clasp status`確認後に`clasp push`を使用します。

## 10. ロールバック

### GitHubの前バージョンへ戻す

履歴確認：

```powershell
git log --oneline
```

安全な確認用ブランチを作成：

```powershell
git switch -c rollback/check
git restore --source <戻したいコミットID> -- .
```

試験後、復旧版として新しいコミットを作成します。共有履歴を壊す`git reset --hard`や強制pushは原則使用しません。

### Apps Scriptの前デプロイへ戻す

1. Apps Scriptの「デプロイ」→「デプロイを管理」
2. 本番デプロイを選ぶ
3. 編集から正常だった以前のバージョンを選ぶ
4. デプロイして同じ本番URLへ反映
5. 客先アカウントで主要操作を再確認

DBスキーマ変更を含む場合は、コードだけを戻す前にバックアップDBとの互換性を確認してください。

## 11. 禁止事項

- 顧客実データ、従業員名、取引先名、実金額をGitHubへ入れない
- スプレッドシートID、スクリプトID、デプロイURLをGitHubへ入れない
- 客先にDBスプレッドシート編集権限を渡さない
- 本番DBを直接編集しない
- Apps ScriptエディタをGitHubと並行して無管理に編集しない
- 本番で`clasp push --force`を不用意に実行しない
- `/dev` URLを本番として共有しない
- テストデータを本番DBへ残したまま運用開始しない

## 12. 更新時の基本手順

1. GitHubから最新化
2. ローカル試験
3. テスト用Apps Scriptへ同期
4. テストDBで結合試験
5. GitHubへコミット・Push
6. 本番DBバックアップ
7. Apps Scriptの新バージョンを作成
8. 既存の本番デプロイを新バージョンへ更新
9. 客先アカウントで動作確認

# 経営管理Webシステム

Google Apps ScriptとGoogleスプレッドシートで動作する、仕入・製造・販売・在庫・資金・損益管理システムです。

## 正本と顧客環境

- GitHub：プログラムと設計の正本
- Apps Script：顧客ごとの実行環境
- Googleスプレッドシート：顧客ごとの業務DB
- WebアプリURL：顧客が日々入力する入口

顧客ごとにApps Script、DBスプレッドシート、Webアプリのデプロイを分離します。顧客実データ、ID、URL、個人名、取引先名、実金額をGitHubへ保存しません。

WFS運用では、SSDを開発作業場所、GitHubをコード・設計・履歴の正本、Google Driveをユーザー向けテンプレート・操作説明・運用資料の保管場所として扱います。新規顧客環境はGitHub原本から作成し、顧客向け資料はGoogle Driveで管理します。

## 主な機能

- 仕入、工程、製造、売上
- 委託出荷、委託販売報告
- 勤怠、経費、給与予定
- 在庫、棚卸、売掛、買掛、資金繰り
- 部門別損益、商品別損益、人別分析、工程分析
- マスタ管理、操作監査

## データ設計

- `M_`：マスタ原本
- `T_`：取引原本
- `A_`：原本から再計算可能な集計・管理表
- `LOG`：監査記録

ブラウザのlocalStorage等を正式な業務データ保存先には使用しません。詳細は[DB_SHEET_MAP.md](DB_SHEET_MAP.md)を参照してください。

## 導入

clone、Apps Script作成、DB初期化、権限設定、Webアプリ公開、客先共有は[SETUP.md](SETUP.md)の順番で実施してください。

## 試験状況

- ローカル自動試験：11件PASS
- Googleスプレッドシート結合試験：15領域PASS

詳細は[PHASE2_TEST_REPORT.md](PHASE2_TEST_REPORT.md)を参照してください。

## 変更履歴

[CHANGELOG.md](CHANGELOG.md)を参照してください。

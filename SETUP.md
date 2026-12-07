# 運用版のセットアップ手順

フロント（Cloudflare Pages）＋ バックエンド（Supabase）で、**招待された人だけが見られる**形にします。
アカウント作成だけご自身でお願いします。それ以外（SQL・アプリ側の設定・デプロイ）はこちらで進められます。

---

## 1. Supabase（データベース＋ログイン）

### 1-1. プロジェクトを作る
1. https://supabase.com/ → **Start your project** → GitHub でサインイン（無料）
2. **New project** を押し、以下を入力
   - Name: `kokkaku-board`（何でも可）
   - Database Password: 自動生成でOK（**控えておく**）
   - Region: **Northeast Asia (Tokyo)** を選ぶ
3. 作成に2分ほどかかります

### 1-2. テーブルを作る
1. 左メニュー **SQL Editor** → **New query**
2. このリポジトリの `supabase/schema.sql` の中身を**全部貼り付け**て **Run**
3. `Success. No rows returned` と出れば完了

### 1-2b. 追加の変更（migrations）を順に流す
`supabase/migrations/` の中のファイルを、番号の順に SQL Editor で実行する。何度流しても同じ結果になる。

- `002_subtype_lifeline_review.sql`：危険の種類、ライフライン、事件の承認制、記者・デスクの役割
- `003_emergency_incidents.sql`：非常時モード（デスク・管理者が切り替え）、事象の登録、非常時の投稿を事象に自動で紐づけ
- `004_official_auto_mode.sql`：気象庁の発表の取り込みと、非常時モードへの自動切り替え（下の「1-2c」も必要）
- `005_manual_evacuation.sql`：市町村の避難情報（高齢者等避難・避難指示・緊急安全確保）を、デスクが「公式の発表」の欄に手で載せる。Lアラートを受け取れるようになるまでのつなぎ

### 1-2c. 気象庁の発表を1分ごとに取り込む（自動切り替え）
対象は愛知・岐阜・三重。入る条件は、レベル4以上の大雨・土砂災害・高潮・氾濫、震度5弱以上、津波警報以上、南海トラフ地震臨時情報（巨大地震警戒）。平時に戻すのはデスク。

1. SQL Editor で `004_official_auto_mode.sql` を Run
2. Supabase の **Edge Functions** →「Deploy a new function」→「Via Editor」
   - 名前：`jma-watch`
   - 中身：最初に入っているお手本を全部消し、`supabase/functions/jma-watch/index.ts` を全部貼り付けて **Deploy**
   - URL の名前（slug）は Supabase が自動で付ける（例：`swift-worker`）。表示名を変えても URL は変わらないので、次の function_url には関数の Settings 画面の cURL に出ている URL を使う
3. できた `jma-watch` の設定で **Verify JWT（Enforce JWT verification）をオフ** にする（代わりに合言葉で守る）
4. SQL Editor で、関数のURLを登録する（`<project-ref>` は自分のプロジェクトのもの）
   ```sql
   update watch_config set function_url = 'https://<project-ref>.supabase.co/functions/v1/<slug>';
   ```
5. 2〜3分待って、動いているか確かめる
   ```sql
   select last_run, last_count, last_error from watch_config;
   select key, label, level, active, report_time from official_alerts order by report_time desc limit 10;
   ```
   止めたいとき：`update watch_config set enabled = false;`

お試しデータを入れる場合は、そのあとに `supabase/seed.sql` を実行する（重複しない）。

### 1-3. 自分を招待リストに入れる
SQL Editor で、使う人のメールアドレスを登録します（後から何度でも追加できます）。

```sql
insert into allowed_emails (email, note) values
  ('あなた@example.com', '管理者'),
  ('同僚A@example.com', ''),
  ('同僚B@example.com', '');
```

> ここに入っていないアドレスは、ログインできても**中身が一切見えません**（データベース側で遮断されます）。

### 1-4. メールリンクの設定
1. 左メニュー **Authentication → Providers → Email** を開く
2. **Enable Email provider** がON、**Confirm email** がONであることを確認
3. **Authentication → URL Configuration** の **Site URL** に、後で決まる公開URL（例 `https://kokkaku-board.pages.dev`）を入れる
   - **Redirect URLs** にも同じURLを追加してください
   - まだURLが決まっていない場合は、手順2のあとで設定すればOKです

> 無料枠のメール送信は **1時間あたり数通** の制限があります。社内で本格的に使うなら
> Authentication → Emails から SendGrid / Resend 等を設定すると安定します（後からで可）。

### 1-5. 接続情報を控える
**Project Settings → API** を開き、次の2つをコピーしてください。

| 項目 | 使い道 |
|---|---|
| **Project URL** | `https://xxxx.supabase.co` |
| **anon public** キー | ブラウザに埋め込む公開鍵。これは共有して大丈夫です |

> ⚠️ **service_role** キーは絶対に渡さないでください。全データを操作できる管理者用の鍵です。

---

## 2. Cloudflare Pages（フロントの置き場所）

1. https://dash.cloudflare.com/sign-up でアカウント作成（無料）
2. 左メニュー **Workers & Pages** → **Create** → **Pages** → **Connect to Git**
3. GitHub を連携し、`kokkaku-prototype-94841033ec` リポジトリを選ぶ
4. ビルド設定
   - Framework preset: **Vite**
   - Build command: `npm run build`
   - Build output directory: `dist`
5. **Environment variables** に手順1-5の2つを追加
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
6. **Save and Deploy** → 数分で `https://〇〇.pages.dev` が発行されます
7. 発行されたURLを、Supabase の **Site URL / Redirect URLs**（手順1-4）に設定する

### 二重の鍵をかけたい場合（任意）
Cloudflare の **Zero Trust → Access → Applications** で、このページ自体に
「指定したメールアドレスだけ開ける」関所を追加できます（無料枠50人）。
アプリ側のログインと合わせて二重になります。

---

## 3. 手元で動かす場合

```bash
cp .env.example .env.local   # 中身を手順1-5の値に書き換える
npm run dev
```

`.env.local` は Git に入らない設定済みです。

---

## 運用メモ

- **人を増やす**：SQL Editor で `insert into allowed_emails ...` を実行するだけ
- **記者・デスクにする**：`update members set role = 'desk' where email = '...';`（記者は `'reporter'`、管理者は `'admin'`）。事件の投稿を公開できるようになる
- **人を外す**：`delete from members where email = '...';` と `delete from allowed_emails where email = '...';`
- **投稿を消す**：`delete from posts where id = '...';`（削除依頼3件超で自動削除もされます）
- **5分に1回の制限**：データベース側で強制しています。画面を再読み込みしても回避できません
- **データの書き出し**：Table Editor から CSV で出せます。QGIS で使う場合は `lat` / `lng` 列をそのまま読み込めます

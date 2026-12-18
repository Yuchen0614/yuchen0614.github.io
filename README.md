# 專案總站（yuchen0614.github.io）

<https://yuchen0614.github.io/>

自動收錄 GitHub 帳號下所有「有網站的專案」（根目錄有 `index.html` 且 Pages 已啟用），
產生卡片式總站首頁。**新增專案不用改這個 repo**：只要新專案有 `index.html`，
GitHub Actions 每 4 小時會自動掃描、抓標題／描述、重新產生首頁並 commit。

## 運作方式

- `.github/workflows/update-hub.yml`：定時（每 4 小時）、手動（Actions → Run workflow）、
  或修改 `.github/` 時執行，跑 `.github/scripts/build_hub.py`，有變更就自動 commit `index.html`。
- `.github/scripts/build_hub.py`：
  1. 列出 `yuchen0614` 所有非 fork 的公開 repo
  2. 用 Contents API 檢查根目錄是否有 `index.html`（沒有 → 不是網站，略過）
  3. 抓 `https://yuchen0614.github.io/<repo>/` 的 `og:title`／`<title>`／meta description
  4. 名稱含 study/exam/midterm/final/notes/複習/題庫… → 課程複習，其他 → 工具與實驗
  5. 產生 `index.html`（含搜尋框、響應式卡片、深色模式）

## 手動控制單一專案

- **隱藏**：在該 repo 的 About → Topics 加 `no-hub`
- **強制分類**：Topics 加 `study` 或 `tool`
- **覆寫標題／描述／圖示**：在 `overrides.json` 加
  ```json
  {
    "repo-name": { "title": "自訂標題", "desc": "自訂描述", "icon": "🚀", "category": "study" }
  }
  ```
  沒有覆寫時，標題與描述會直接抓網站自己的 `og:title` 與 meta description，
  所以平常只要把網站本身的 meta 寫好即可。

## 本機預覽／重建

```bash
export GITHUB_TOKEN=<token>
python .github/scripts/build_hub.py
# 直接開 index.html 預覽
```

或到 GitHub repo → Actions → **Update hub** → Run workflow 立即更新。

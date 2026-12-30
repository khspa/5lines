# 《動搖》

無預設選項的五回合文字談判遊戲。玩家在每個情境中只有五句話的機會，必須靠說服、交易或洞察動搖對手的決定，同時避開禁忌紅線與文字暗門。

完整規格見 [SPEC.md](./SPEC.md)。

## 本地開發

```bash
cp .env.example .env.local
# 填入 GEMINI_API_KEY（選填 FEEDBACK_WEBHOOK_URL / FEEDBACK_SECRET）
npm install
npm run dev
```

## 建置與檢查

```bash
npm run typecheck
npm run build
```

## 部署（GCP Cloud Run）

- 專案：`project-94a6c114-6d13-4efd-a21`
- 區域：`asia-east1`
- 服務：`sway`（舊服務 `five-lines` 仍保留以免影響既有連結）
- 機密：`GEMINI_API_KEY`（透過 Secret Manager 掛載）
- CI/CD：`.github/workflows/deploy-cloudrun.yml`（需於 GitHub repo 設定 `GCP_WIF_PROVIDER` 與 `GCP_SERVICE_ACCOUNT` variables）

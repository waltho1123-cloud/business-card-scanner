# 名片掃描器 - Google Cloud 設定指南

本應用程式需要 Google Cloud 專案才能使用 Google Sheets 和 Google Drive 功能。請依照以下步驟進行設定。

## 📋 設定步驟

### 步驟 1：建立 Google Cloud 專案

1. 前往 [Google Cloud Console](https://console.cloud.google.com/)
2. 點擊頁面頂部的專案選擇器
3. 點擊「新增專案」
4. 輸入專案名稱（例如：`名片掃描器`）
5. 點擊「建立」

### 步驟 2：啟用必要的 API

1. 在 Google Cloud Console 左側選單中，選擇「API 和服務」>「程式庫」
2. 搜尋並啟用以下 API：
   - **Google Sheets API** - 用於儲存名片資料
   - **Google Drive API** - 用於上傳名片圖片
   - **Cloud Vision API** - 用於 OCR 文字辨識（重要！）

### 步驟 3：設定 OAuth 同意畫面

1. 前往「API 和服務」>「OAuth 同意畫面」
2. 選擇「外部」使用者類型（除非您有 Google Workspace）
3. 填寫必要資訊：
   - 應用程式名稱：`名片掃描器`
   - 使用者支援電子郵件：您的電子郵件
   - 開發人員聯絡資訊：您的電子郵件
4. 點擊「儲存並繼續」
5. 在「範圍」頁面，點擊「新增或移除範圍」
6. 新增以下範圍：
   - `https://www.googleapis.com/auth/spreadsheets`
   - `https://www.googleapis.com/auth/drive.file`
7. 點擊「儲存並繼續」
8. 在「測試使用者」頁面，新增您要用來測試的 Google 帳號
9. 點擊「儲存並繼續」

### 步驟 4：建立 OAuth 2.0 憑證

1. 前往「API 和服務」>「憑證」
2. 點擊「建立憑證」>「OAuth 用戶端 ID」
3. 選擇應用程式類型：**網路應用程式**
4. 輸入名稱（例如：`名片掃描器 Web`）
5. 在「已授權的 JavaScript 來源」中，新增：
   - `http://localhost:3000`（本機開發）
   - `http://localhost:5500`（VS Code Live Server）
   - `http://127.0.0.1:5500`
   - 您的正式網域（如果有的話）
6. 點擊「建立」
7. **複製您的 Client ID**（格式類似：`xxxxx.apps.googleusercontent.com`）

### 步驟 5：設定 Client ID

1. 開啟 `modules/google-api.js` 檔案
2. 找到 `CONFIG` 物件
3. 將 `CLIENT_ID` 替換為您剛才複製的 Client ID：

```javascript
const CONFIG = {
    CLIENT_ID: '您的實際_CLIENT_ID.apps.googleusercontent.com',
    // ... 其他設定
};
```

## 🚀 執行應用程式

### 方法 1：使用 VS Code Live Server

1. 在 VS Code 中安裝 Live Server 擴充套件
2. 右鍵點擊 `index.html`
3. 選擇「Open with Live Server」

### 方法 2：使用 Python HTTP Server

```bash
cd /Users/waltho1123/.gemini/antigravity/playground/giant-oort
python3 -m http.server 3000
```

然後在瀏覽器開啟 `http://localhost:3000`

### 方法 3：使用 Node.js

```bash
npx serve .
```

## 📱 在手機上使用

要在手機上使用相機功能，您需要：

1. 使用 HTTPS（相機 API 需要安全連線）
2. 或使用 localhost（某些瀏覽器允許）

### 開發時的解決方案

使用 ngrok 建立臨時的 HTTPS 隧道：

```bash
npx ngrok http 3000
```

這會給您一個 HTTPS URL，可以在手機上使用。

## ⚠️ 注意事項

1. **測試模式限制**：在 OAuth 同意畫面發布之前，只有您新增的測試使用者可以登入。

2. **API 配額**：Google API 有免費配額限制，一般個人使用不會超過。

3. **資料安全**：您的名片資料會儲存在您自己的 Google Drive 和 Google Sheets 中。

## 🔧 疑難排解

### 「此應用程式未經驗證」警告

這是正常的，因為應用程式處於測試模式。點擊「進階」>「前往 [應用程式名稱]（不安全）」即可繼續。

### 相機無法啟動

- 確認網站使用 HTTPS 或 localhost
- 確認已授予相機權限
- 嘗試使用 Chrome 瀏覽器

### Google 登入失敗

- 確認 Client ID 設定正確
- 確認 JavaScript 來源 URL 已正確設定
- 檢查瀏覽器控制台的錯誤訊息

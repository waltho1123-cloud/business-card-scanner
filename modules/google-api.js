/**
 * Google API 整合模組 - Google API Module
 * 處理 OAuth 認證、Google Sheets 和 Google Drive 操作
 */

// Google API 設定
// 注意：您需要在 Google Cloud Console 建立專案並取得 Client ID
// 請將下方的 CLIENT_ID 替換為您自己的 Client ID
const CONFIG = {
    CLIENT_ID: '416974863565-mt253fubu1516p3igm66kc9n3aciga6e.apps.googleusercontent.com',
    API_KEY: '', // 如果需要的話
    DISCOVERY_DOCS: [
        'https://sheets.googleapis.com/$discovery/rest?version=v4',
        'https://www.googleapis.com/discovery/v1/apis/drive/v3/rest'
    ],
    // 使用完整的 drive 權限以支援存取使用者指定的現有 Sheet 和資料夾
    // 新增 profile 和 email 以取得使用者資訊
    SCOPES: [
        'https://www.googleapis.com/auth/spreadsheets',
        'https://www.googleapis.com/auth/drive',
        'https://www.googleapis.com/auth/userinfo.profile',
        'https://www.googleapis.com/auth/userinfo.email'
    ].join(' ')
};

class GoogleAPIManager {
    constructor() {
        this.isSignedIn = false;
        this.tokenClient = null;
        this.accessToken = null;
        this.userInfo = null;
        this.sheetId = null;
        this.folderId = null;
    }

    /**
     * 初始化 Google API
     * @returns {Promise<boolean>} 是否成功初始化
     */
    async init() {
        return new Promise((resolve, reject) => {
            // 等待 gapi 載入
            const checkGapi = setInterval(() => {
                if (typeof gapi !== 'undefined' && typeof google !== 'undefined') {
                    clearInterval(checkGapi);
                    this.initializeGapi().then(resolve).catch(reject);
                }
            }, 100);

            // 超時處理
            setTimeout(() => {
                clearInterval(checkGapi);
                reject(new Error('Google API 載入超時'));
            }, 15000);
        });
    }

    /**
     * 初始化 GAPI 客戶端
     */
    async initializeGapi() {
        try {
            // 載入 gapi client
            await new Promise((resolve) => {
                gapi.load('client', resolve);
            });

            // 初始化 client
            await gapi.client.init({
                discoveryDocs: CONFIG.DISCOVERY_DOCS
            });

            // 初始化 Google Identity Services
            this.tokenClient = google.accounts.oauth2.initTokenClient({
                client_id: CONFIG.CLIENT_ID,
                scope: CONFIG.SCOPES,
                callback: (response) => {
                    if (response.access_token) {
                        this.accessToken = response.access_token;
                        this.isSignedIn = true;
                        gapi.client.setToken({ access_token: response.access_token });
                        // 儲存 token 到 localStorage
                        this.saveToken(response.access_token);
                        this.loadUserInfo();
                    }
                }
            });

            // 檢查是否有儲存的設定
            this.loadSettings();

            // 嘗試恢復已儲存的登入狀態
            await this.tryRestoreToken();

            console.log('Google API 初始化完成');
            return true;
        } catch (error) {
            console.error('Google API 初始化失敗:', error);
            throw error;
        }
    }

    /**
     * 登入 Google
     * @returns {Promise<void>}
     */
    async signIn() {
        return new Promise((resolve, reject) => {
            try {
                // 更新回調以處理 Promise
                this.tokenClient.callback = async (response) => {
                    if (response.error) {
                        reject(response);
                        return;
                    }

                    this.accessToken = response.access_token;
                    this.isSignedIn = true;
                    gapi.client.setToken({ access_token: response.access_token });

                    // 儲存 token 到 localStorage
                    this.saveToken(response.access_token);

                    // 載入使用者資訊（即使失敗也不影響登入狀態）
                    try {
                        await this.loadUserInfo();
                    } catch (userInfoError) {
                        console.warn('載入使用者資訊失敗，但登入狀態仍有效:', userInfoError);
                    }

                    resolve();
                };

                // 請求存取權杖
                this.tokenClient.requestAccessToken({ prompt: 'consent' });
            } catch (error) {
                reject(error);
            }
        });
    }

    /**
     * 登出
     */
    signOut() {
        if (this.accessToken) {
            google.accounts.oauth2.revoke(this.accessToken);
        }
        this.accessToken = null;
        this.isSignedIn = false;
        this.userInfo = null;
        gapi.client.setToken(null);
        // 清除儲存的 token
        this.clearToken();
    }

    /**
     * 載入使用者資訊
     */
    async loadUserInfo() {
        try {
            const response = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
                headers: {
                    'Authorization': `Bearer ${this.accessToken}`
                }
            });
            this.userInfo = await response.json();
            console.log('使用者資訊:', this.userInfo);
        } catch (error) {
            console.error('載入使用者資訊失敗:', error);
        }
    }

    /**
     * 載入儲存的設定
     */
    loadSettings() {
        const settings = localStorage.getItem('cardScannerSettings');
        if (settings) {
            const parsed = JSON.parse(settings);
            this.sheetId = parsed.sheetId || null;
            this.folderId = parsed.folderId || null;
        }
    }

    /**
     * 儲存 Google Token 到 localStorage
     * @param {string} token - Access Token
     */
    saveToken(token) {
        const tokenData = {
            accessToken: token,
            savedAt: Date.now()
        };
        localStorage.setItem('googleToken', JSON.stringify(tokenData));
        console.log('Google Token 已儲存');
    }

    /**
     * 清除已儲存的 Token
     */
    clearToken() {
        localStorage.removeItem('googleToken');
        console.log('Google Token 已清除');
    }

    /**
     * 嘗試恢復已儲存的登入狀態
     * @returns {Promise<boolean>} 是否成功恢復
     */
    async tryRestoreToken() {
        try {
            const tokenDataStr = localStorage.getItem('googleToken');
            if (!tokenDataStr) {
                console.log('沒有儲存的 Token');
                return false;
            }

            const tokenData = JSON.parse(tokenDataStr);
            const token = tokenData.accessToken;

            // 檢查 token 是否過期（Google token 通常 1 小時過期）
            const savedAt = tokenData.savedAt || 0;
            const hourInMs = 60 * 60 * 1000;
            if (Date.now() - savedAt > hourInMs) {
                console.log('Token 已過期，需要重新登入');
                this.clearToken();
                return false;
            }

            // 驗證 token 是否仍有效
            const response = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });

            if (!response.ok) {
                console.log('Token 驗證失敗，需要重新登入');
                this.clearToken();
                return false;
            }

            // Token 有效，恢復登入狀態
            this.accessToken = token;
            this.isSignedIn = true;
            gapi.client.setToken({ access_token: token });
            this.userInfo = await response.json();

            console.log('已恢復 Google 登入狀態:', this.userInfo.email);
            return true;
        } catch (error) {
            console.error('恢復登入狀態失敗:', error);
            this.clearToken();
            return false;
        }
    }

    /**
     * 儲存設定
     */
    saveSettings() {
        localStorage.setItem('cardScannerSettings', JSON.stringify({
            sheetId: this.sheetId,
            folderId: this.folderId
        }));
    }

    /**
     * 設定 Sheet ID
     * @param {string} sheetId - Google Sheet ID
     */
    setSheetId(sheetId) {
        this.sheetId = sheetId;
        this.saveSettings();
    }

    /**
     * 設定 Drive 資料夾 ID
     * @param {string} folderId - Google Drive 資料夾 ID
     */
    setFolderId(folderId) {
        this.folderId = folderId;
        this.saveSettings();
    }

    /**
     * 建立新的 Google Sheet
     * @returns {Promise<string>} Sheet ID
     */
    async createSheet() {
        try {
            const response = await gapi.client.sheets.spreadsheets.create({
                resource: {
                    properties: {
                        title: `名片掃描記錄_${new Date().toLocaleDateString('zh-TW')}`
                    },
                    sheets: [{
                        properties: {
                            title: '名片資料'
                        },
                        data: [{
                            rowData: [{
                                values: [
                                    { userEnteredValue: { stringValue: '姓名' } },
                                    { userEnteredValue: { stringValue: '職稱' } },
                                    { userEnteredValue: { stringValue: '公司' } },
                                    { userEnteredValue: { stringValue: '電話' } },
                                    { userEnteredValue: { stringValue: 'Email' } },
                                    { userEnteredValue: { stringValue: '名片圖片連結' } },
                                    { userEnteredValue: { stringValue: '掃描時間' } }
                                ]
                            }]
                        }]
                    }]
                }
            });

            this.sheetId = response.result.spreadsheetId;
            this.saveSettings();

            console.log('已建立新的 Google Sheet:', this.sheetId);
            return this.sheetId;
        } catch (error) {
            console.error('建立 Sheet 失敗:', error);
            throw error;
        }
    }

    /**
     * 取得 Google Sheet 中所有工作表名稱
     * @returns {Promise<string[]>} 工作表名稱列表
     */
    async getSheetNames() {
        try {
            const response = await gapi.client.sheets.spreadsheets.get({
                spreadsheetId: this.sheetId,
                fields: 'sheets.properties.title'
            });

            const sheets = response.result.sheets || [];
            const names = sheets.map(s => s.properties.title);
            console.log('[GoogleAPI] 偵測到的工作表名稱:', names);
            return names;
        } catch (error) {
            console.error('[GoogleAPI] 無法取得工作表名稱:', error);
            return [];
        }
    }

    /**
     * 寫入資料到 Google Sheet
     * @param {Object} cardInfo - 名片資訊
     * @param {string} imageUrl - 名片圖片 URL
     * @returns {Promise<Object>} 寫入結果
     */
    async appendToSheet(cardInfo, imageUrl = '') {
        try {
            // 如果沒有 Sheet ID，建立新的
            if (!this.sheetId) {
                await this.createSheet();
            }

            const timestamp = new Date().toLocaleString('zh-TW');
            const values = [[
                cardInfo.name || '',
                cardInfo.title || '',
                cardInfo.company || '',
                cardInfo.phone || '',
                cardInfo.email || '',
                imageUrl || '',
                timestamp
            ]];

            // 先取得實際的工作表名稱
            const actualSheetNames = await this.getSheetNames();
            console.log('[GoogleAPI] 實際工作表名稱:', actualSheetNames);

            // 建立候選範圍列表
            // 優先使用不指定工作表名稱的方式（自動使用第一個工作表）
            let candidateRanges = ['A:G'];

            // 如果有偵測到工作表名稱，加入這些範圍作為備用
            if (actualSheetNames.length > 0) {
                // 優先匹配包含「名片」或「掃描」的工作表
                for (const name of actualSheetNames) {
                    if (name.includes('名片') || name.includes('掃描') || name.includes('記錄')) {
                        candidateRanges.push(`${name}!A:G`);
                    }
                }
                // 加入其他工作表
                for (const name of actualSheetNames) {
                    const range = `${name}!A:G`;
                    if (!candidateRanges.includes(range)) {
                        candidateRanges.push(range);
                    }
                }
            }

            console.log('[GoogleAPI] 將嘗試以下範圍:', candidateRanges);
            console.log('[GoogleAPI] 使用的 Sheet ID:', this.sheetId);
            console.log('[GoogleAPI] 要寫入的資料:', values);

            let lastError = null;
            let lastErrorDetails = null;

            // 依序嘗試每一個範圍
            for (const range of candidateRanges) {
                try {
                    console.log(`[GoogleAPI] 嘗試寫入 Sheet (範圍: ${range})...`);
                    console.log(`[GoogleAPI] 完整請求: spreadsheetId=${this.sheetId}, range=${range}`);

                    const response = await gapi.client.sheets.spreadsheets.values.append({
                        spreadsheetId: this.sheetId,
                        range: range,
                        valueInputOption: 'USER_ENTERED',
                        resource: { values }
                    });

                    console.log(`[GoogleAPI] 資料已寫入 Sheet (${range}):`, response.result);
                    return {
                        success: true,
                        sheetId: this.sheetId,
                        sheetUrl: `https://docs.google.com/spreadsheets/d/${this.sheetId}`
                    };

                } catch (error) {
                    // 詳細記錄錯誤
                    const errorInfo = {
                        status: error.status,
                        message: error.message,
                        result: error.result,
                        body: error.body
                    };
                    console.warn(`[GoogleAPI] 寫入失敗 (範圍: ${range}):`, errorInfo);

                    // 解析詳細錯誤訊息
                    let detailedError = '';
                    if (error.result && error.result.error) {
                        detailedError = `${error.result.error.code}: ${error.result.error.message}`;
                    } else if (error.body) {
                        try {
                            const body = JSON.parse(error.body);
                            if (body.error) {
                                detailedError = `${body.error.code}: ${body.error.message}`;
                            }
                        } catch (e) {}
                    }
                    console.warn(`[GoogleAPI] 詳細錯誤: ${detailedError || error.message}`);

                    lastError = error;
                    lastErrorDetails = detailedError;
                    // Continue to next candidate
                }
            }

            // All attempts failed
            if (lastError) {
                console.error('[GoogleAPI] 所有範圍都失敗了，最後錯誤:', lastErrorDetails);
                throw lastError;
            } else {
                throw new Error('無法寫入任何工作表');
            }
        } catch (error) {
            console.error('[GoogleAPI] 寫入 Google Sheet 失敗 (所有嘗試均失敗):', error);

            // 嘗試解析錯誤訊息
            let msg = error.message;
            if (error.result && error.result.error && error.result.error.message) {
                msg = error.result.error.message;
            } else if (error.body) {
                try {
                    const body = JSON.parse(error.body);
                    if (body.error && body.error.message) {
                        msg = body.error.message;
                    }
                } catch (e) {
                    if (typeof error.body === 'string') msg = error.body;
                }
            }

            // Check for 403 specifically
            if (error.status === 403 || (error.result && error.result.error && error.result.error.code === 403)) {
                msg = '沒有權限存取此 Google Sheet。請確認您有編輯權限，或重新登入。';
            }

            return { success: false, error: msg || '寫入 Sheet 失敗 (未知錯誤)' };
        }
    }

    /**
     * 建立 Google Drive 資料夾
     * @returns {Promise<string>} 資料夾 ID
     */
    async createFolder() {
        try {
            const response = await gapi.client.drive.files.create({
                resource: {
                    name: '名片掃描存檔',
                    mimeType: 'application/vnd.google-apps.folder'
                },
                fields: 'id'
            });

            this.folderId = response.result.id;
            this.saveSettings();

            console.log('已建立 Drive 資料夾:', this.folderId);
            return this.folderId;
        } catch (error) {
            console.error('建立資料夾失敗:', error);
            throw error;
        }
    }

    /**
     * 上傳圖片到 Google Drive
     * @param {string} dataURL - 圖片 Data URL
     * @param {string} fileName - 檔案名稱
     * @returns {Promise<Object>} 上傳結果
     */
    async uploadImage(dataURL, fileName = null) {
        try {
            // 如果沒有資料夾 ID，建立新的
            if (!this.folderId) {
                await this.createFolder();
            }

            // 準備檔案名稱
            const timestamp = Date.now();
            const name = fileName || `名片_${timestamp}.jpg`;

            // 將 Data URL 轉換為 Blob
            const response = await fetch(dataURL);
            const blob = await response.blob();

            // 準備 metadata
            const metadata = {
                name: name,
                mimeType: 'image/jpeg',
                parents: [this.folderId]
            };

            // 使用 FormData 進行 multipart 上傳
            const form = new FormData();
            form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
            form.append('file', blob);

            // 執行上傳
            const uploadResponse = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink,webContentLink', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.accessToken}`
                },
                body: form
            });

            if (!uploadResponse.ok) {
                const errorText = await uploadResponse.text();
                console.error('上傳錯誤詳情:', errorText);
                if (uploadResponse.status === 403) {
                    throw new Error('沒有權限上傳到此 Google Drive 資料夾。請確認：1) 您已登入正確的 Google 帳號 2) 您有此資料夾的編輯權限 3) 請重新登入 Google 以獲取新權限');
                }
                throw new Error(`上傳失敗: ${uploadResponse.status}`);
            }

            const result = await uploadResponse.json();

            // 設定檔案為可透過連結檢視
            await this.setFilePermission(result.id);

            console.log('圖片已上傳至 Drive:', result);
            return {
                success: true,
                fileId: result.id,
                viewUrl: result.webViewLink,
                downloadUrl: result.webContentLink || `https://drive.google.com/uc?export=view&id=${result.id}`
            };
        } catch (error) {
            console.error('上傳圖片失敗:', error);
            // 提供更詳細的錯誤訊息
            if (error.message && error.message.includes('403')) {
                throw new Error('沒有權限上傳到 Google Drive。請重新登入 Google 以獲取新權限。');
            }
            throw error;
        }
    }

    /**
     * 設定檔案權限（可透過連結檢視）
     * @param {string} fileId - 檔案 ID
     */
    async setFilePermission(fileId) {
        try {
            await gapi.client.drive.permissions.create({
                fileId: fileId,
                resource: {
                    role: 'reader',
                    type: 'anyone'
                }
            });
        } catch (error) {
            console.warn('設定檔案權限失敗:', error);
            // 不中斷流程
        }
    }

    /**
     * 取得 Sheet URL
     * @returns {string} Sheet URL
     */
    getSheetUrl() {
        if (!this.sheetId) return '';
        return `https://docs.google.com/spreadsheets/d/${this.sheetId}`;
    }

    /**
     * 取得 Drive 資料夾 URL
     * @returns {string} 資料夾 URL
     */
    getFolderUrl() {
        if (!this.folderId) return '';
        return `https://drive.google.com/drive/folders/${this.folderId}`;
    }
}

export default GoogleAPIManager;
export { CONFIG };

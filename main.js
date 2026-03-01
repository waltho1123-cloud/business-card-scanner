/**
 * 名片掃描器 - 主程式
 * Business Card Scanner - Main Application
 */

const APP_VERSION = '20260301q';
console.log('%c[主程式] 版本: ' + APP_VERSION, 'color: lime; font-size: 20px; font-weight: bold; background: black; padding: 4px 8px;');

import CameraManager from './modules/camera.js';
import CardDetector from './modules/card-detector.js?v=20260301g';
import BgRemover from './modules/bg-remover.js?v=20260301g';
import OCRProcessor from './modules/ocr.js';
import GoogleAPIManager from './modules/google-api.js';

// ====================================
// 全域狀態
// ====================================
const state = {
    currentScreen: 'loading',
    capturedImage: null,
    croppedCard: null,
    ocrResult: null,
    isProcessing: false,

    // 雙面掃描狀態
    currentSide: 'front',  // 'front' 或 'back'
    frontImage: null,      // 正面圖片
    backImage: null,       // 背面圖片
    frontOCR: null,        // 正面 OCR 結果
    backOCR: null          // 背面 OCR 結果
};

// 模組實例
const camera = new CameraManager();
const cardDetector = new CardDetector();
const bgRemover = new BgRemover();
const ocrProcessor = new OCRProcessor();
const googleAPI = new GoogleAPIManager();

// ====================================
// DOM 元素參照
// ====================================
const elements = {
    // 畫面
    loadingScreen: null,
    mainScreen: null,
    previewScreen: null,
    resultScreen: null,
    settingsScreen: null,

    // 載入畫面
    loadingText: null,

    // 相機
    cameraPreview: null,
    overlayCanvas: null,
    captureBtn: null,
    switchCameraBtn: null,
    galleryBtn: null,

    // 狀態列
    statusBar: null,
    statusText: null,

    // Google 認證
    authBtn: null,
    authText: null,

    // 預覽畫面
    backBtn: null,
    confirmBtn: null,
    croppedCardCanvas: null,
    retakeBtn: null,
    manualCropBtn: null,

    // 雙面掃描
    frontTab: null,
    backTab: null,
    frontPreview: null,
    backPreview: null,
    backCardCanvas: null,
    backPlaceholder: null,
    backBadge: null,
    addBackBtn: null,

    // OCR 欄位
    fieldName: null,
    fieldTitle: null,
    fieldCompany: null,
    fieldPhone: null,
    fieldEmail: null,

    // 儲存
    saveBtn: null,

    // 結果畫面
    resultIcon: null,
    resultMessage: null,
    sheetsStatus: null,
    driveStatus: null,
    scanAnotherBtn: null,
    viewSheetBtn: null,

    // 設定
    sheetIdInput: null,
    folderIdInput: null,
    saveSettingsBtn: null,
    googleAccountInfo: null,
    googleSignoutBtn: null,

    // OpenAI API Key 設定
    openaiApiKeyInput: null,
    toggleApiKeyVisibility: null,
    ocrStatus: null,
    testApiKeyBtn: null,
    saveApiKeyBtn: null,

    // Toast
    toast: null,
    toastIcon: null,
    toastMessage: null,

    // 手動裁剪模態框
    cropModal: null,
    cropCanvas: null,
    closeCropModal: null,
    cancelCropBtn: null,
    applyCropBtn: null,

    // 隱藏元素
    tempCanvas: null,
    fileInput: null,

    // 上傳區域
    uploadArea: null,
    uploadProgress: null,
    progressFill: null,
    progressText: null
};

// ====================================
// 初始化
// ====================================
async function init() {
    console.log('初始化名片掃描器...版本:', APP_VERSION);

    // 取得 DOM 元素參照
    initElements();

    // 在狀態列顯示版本號
    const versionTag = document.getElementById('version-tag');
    if (versionTag) versionTag.textContent = 'v' + APP_VERSION;

    // 綁定事件監聯器
    bindEvents();

    // 更新載入狀態
    updateLoadingStatus('正在載入相機...');

    let cameraReady = false;

    try {
        // 檢查相機支援
        if (CameraManager.isSupported()) {
            try {
                // 嘗試初始化相機
                await camera.init(elements.cameraPreview);
                cameraReady = true;
                console.log('相機初始化成功');
            } catch (cameraError) {
                console.warn('相機初始化失敗，將使用相簿模式:', cameraError.message);
                cameraReady = false;
            }
        } else {
            console.warn('瀏覽器不支援相機功能');
        }

        // 初始化 OCR（在背景進行）
        updateLoadingStatus('正在載入 OCR 引擎...');
        ocrProcessor.init((progress, status) => {
            updateLoadingStatus(`OCR: ${status} (${Math.round(progress * 100)}%)`);
        }).catch(err => {
            console.warn('OCR 初始化延遲:', err);
        });

        // 初始化名片偵測器
        updateLoadingStatus('正在載入圖像處理...');
        cardDetector.init().then(ready => {
            if (ready) {
                console.log('OpenCV.js 已就緒');
            } else {
                console.warn('OpenCV.js 未能載入，將使用備用方案');
            }
        });

        // 初始化 Google API
        updateLoadingStatus('正在連接 Google 服務...');
        try {
            await googleAPI.init();
            updateAuthButton();
        } catch (error) {
            console.warn('Google API 初始化失敗，稍後可手動登入:', error);
        }

        // 載入儲存的設定
        loadSavedSettings();

        // 切換到主畫面
        updateLoadingStatus('準備完成！');
        await delay(500);
        switchScreen('main');

        // 更新相機狀態 UI
        if (!cameraReady) {
            // 隱藏拍照按鈕，顯示提示
            if (elements.captureBtn) {
                elements.captureBtn.style.display = 'none';
            }
            if (elements.switchCameraBtn) {
                elements.switchCameraBtn.style.display = 'none';
            }
            updateStatus('無相機，請點擊相簿圖示選擇圖片', '');
            showToast('未偵測到相機，請使用相簿選擇名片圖片', 'info');

            // 顯示無相機提示
            showNoCameraMessage();
        } else {
            updateStatus('準備就緒', '');
        }

        console.log('名片掃描器初始化完成');

    } catch (error) {
        console.error('初始化失敗:', error);
        updateLoadingStatus(`錯誤: ${error.message}`);
        showToast(error.message, 'error');
    }
}

/**
 * 顯示無相機提示訊息
 */
function showNoCameraMessage() {
    const cameraContainer = document.querySelector('.camera-container');
    if (cameraContainer) {
        // 隱藏相機預覽
        const videoEl = document.getElementById('camera-preview');
        if (videoEl) videoEl.style.display = 'none';

        // 隱藏對準框
        const cardGuide = document.querySelector('.card-guide');
        if (cardGuide) cardGuide.style.display = 'none';

        // 創建提示訊息
        const messageDiv = document.createElement('div');
        messageDiv.className = 'no-camera-message';
        messageDiv.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                <div style="font-size: 4rem; margin-bottom: 20px;">📁</div>
                <h3 style="color: var(--text-primary); margin-bottom: 10px;">無法存取相機</h3>
                <p style="margin-bottom: 20px;">請點擊下方的相簿按鈕選擇名片圖片</p>
                <label for="file-input" id="select-image-btn" style="
                    display: inline-block;
                    padding: 12px 32px;
                    font-size: 1rem;
                    font-weight: 500;
                    color: var(--text-primary);
                    background: linear-gradient(135deg, var(--primary), var(--secondary));
                    border: none;
                    border-radius: 12px;
                    cursor: pointer;
                ">
                    🖼️ 選擇圖片
                </label>
            </div>
        `;
        cameraContainer.insertBefore(messageDiv, cameraContainer.firstChild);
    }
}

/**
 * 初始化 DOM 元素參照
 */
function initElements() {
    elements.loadingScreen = document.getElementById('loading-screen');
    elements.mainScreen = document.getElementById('main-screen');
    elements.previewScreen = document.getElementById('preview-screen');
    elements.resultScreen = document.getElementById('result-screen');
    elements.settingsScreen = document.getElementById('settings-screen');

    elements.loadingText = document.querySelector('.loading-text');

    elements.cameraPreview = document.getElementById('camera-preview');
    elements.overlayCanvas = document.getElementById('overlay-canvas');
    elements.captureBtn = document.getElementById('capture-btn');
    elements.switchCameraBtn = document.getElementById('switch-camera-btn');
    elements.galleryBtn = document.getElementById('gallery-btn');

    elements.statusBar = document.getElementById('status-bar');
    elements.statusText = document.querySelector('.status-text');

    elements.authBtn = document.getElementById('google-auth-btn');
    elements.authText = elements.authBtn?.querySelector('.auth-text');
    elements.settingsBtn = document.getElementById('settings-btn');

    elements.backBtn = document.getElementById('back-btn');
    elements.confirmBtn = document.getElementById('confirm-btn');
    elements.croppedCardCanvas = document.getElementById('cropped-card-canvas');
    elements.retakeBtn = document.getElementById('retake-btn');
    elements.manualCropBtn = document.getElementById('manual-crop-btn');

    // 雙面掃描元素
    elements.frontTab = document.getElementById('front-tab');
    elements.backTab = document.getElementById('back-tab');
    elements.frontPreview = document.getElementById('front-preview');
    elements.backPreview = document.getElementById('back-preview');
    elements.backCardCanvas = document.getElementById('back-card-canvas');
    elements.backPlaceholder = document.getElementById('back-placeholder');
    elements.backBadge = document.getElementById('back-badge');
    elements.addBackBtn = document.getElementById('add-back-btn');

    elements.fieldName = document.getElementById('field-name');
    elements.fieldTitle = document.getElementById('field-title');
    elements.fieldCompany = document.getElementById('field-company');
    elements.fieldPhone = document.getElementById('field-phone');
    elements.fieldEmail = document.getElementById('field-email');

    elements.saveBtn = document.getElementById('save-btn');

    elements.scanAnotherBtn = document.getElementById('scan-another-btn');
    elements.viewSheetBtn = document.getElementById('view-sheet-btn');

    elements.sheetIdInput = document.getElementById('sheet-id-input');
    elements.folderIdInput = document.getElementById('folder-id-input');
    elements.saveSettingsBtn = document.getElementById('save-settings-btn');
    elements.googleAccountInfo = document.getElementById('google-account-info');
    elements.googleSignoutBtn = document.getElementById('google-signout-btn');
    elements.settingsBackBtn = document.getElementById('settings-back-btn');

    // OpenAI API Key 設定
    elements.openaiApiKeyInput = document.getElementById('openai-api-key-input');
    elements.toggleApiKeyVisibility = document.getElementById('toggle-api-key-visibility');
    elements.ocrStatus = document.getElementById('ocr-status');
    elements.testApiKeyBtn = document.getElementById('test-api-key-btn');
    elements.saveApiKeyBtn = document.getElementById('save-api-key-btn');

    elements.toast = document.getElementById('toast');
    elements.toastIcon = document.querySelector('.toast-icon');
    elements.toastMessage = document.querySelector('.toast-message');

    elements.cropModal = document.getElementById('crop-modal');
    elements.cropCanvas = document.getElementById('crop-canvas');
    elements.cropContainer = document.getElementById('crop-container');
    elements.cropBox = document.getElementById('crop-box');
    elements.closeCropModal = document.getElementById('close-crop-modal');
    elements.cancelCropBtn = document.getElementById('cancel-crop-btn');
    elements.resetCropBtn = document.getElementById('reset-crop-btn');
    elements.applyCropBtn = document.getElementById('apply-crop-btn');
    elements.autoCropBtn = document.getElementById('auto-crop-btn');

    elements.tempCanvas = document.getElementById('temp-canvas');
    elements.fileInput = document.getElementById('file-input');

    // 上傳區域
    elements.uploadArea = document.getElementById('upload-area');
    elements.uploadProgress = document.getElementById('upload-progress');
    elements.progressFill = document.getElementById('progress-fill');
    elements.progressText = document.getElementById('progress-text');
}

/**
 * 綁定事件監聽器
 */
function bindEvents() {
    // 拍照按鈕
    elements.captureBtn?.addEventListener('click', handleCapture);

    // 切換相機
    elements.switchCameraBtn?.addEventListener('click', handleSwitchCamera);

    // 從相簿選擇
    elements.galleryBtn?.addEventListener('click', () => elements.fileInput?.click());
    elements.fileInput?.addEventListener('change', handleFileSelect);

    // 拖曳上傳區域
    if (elements.uploadArea) {
        elements.uploadArea.addEventListener('click', () => elements.fileInput?.click());
        elements.uploadArea.addEventListener('dragover', (e) => {
            e.preventDefault();
            elements.uploadArea.classList.add('drag-over');
        });
        elements.uploadArea.addEventListener('dragleave', () => {
            elements.uploadArea.classList.remove('drag-over');
        });
        elements.uploadArea.addEventListener('drop', handleDrop);
    }

    // Google 認證
    elements.authBtn?.addEventListener('click', handleGoogleAuth);

    // 設定按鈕
    elements.settingsBtn?.addEventListener('click', () => switchScreen('settings'));

    // 預覽畫面
    elements.backBtn?.addEventListener('click', () => switchScreen('main'));
    elements.confirmBtn?.addEventListener('click', () => elements.saveBtn?.click());
    elements.retakeBtn?.addEventListener('click', () => switchScreen('main'));
    elements.manualCropBtn?.addEventListener('click', openCropModal);
    elements.autoCropBtn?.addEventListener('click', handleAutoCrop);

    // 雙面掃描
    elements.frontTab?.addEventListener('click', () => switchCardSide('front'));
    elements.backTab?.addEventListener('click', () => switchCardSide('back'));
    elements.addBackBtn?.addEventListener('click', handleAddBackSide);
    elements.backPlaceholder?.addEventListener('click', handleAddBackSide);

    // 儲存
    elements.saveBtn?.addEventListener('click', handleSave);

    // 結果畫面
    elements.scanAnotherBtn?.addEventListener('click', handleScanAnother);

    // 設定畫面
    elements.settingsBackBtn?.addEventListener('click', () => switchScreen('main'));
    elements.saveSettingsBtn?.addEventListener('click', handleSaveSettings);
    elements.googleSignoutBtn?.addEventListener('click', handleGoogleSignout);

    // OpenAI API Key 設定
    elements.toggleApiKeyVisibility?.addEventListener('click', handleToggleApiKeyVisibility);
    elements.testApiKeyBtn?.addEventListener('click', handleTestApiKey);
    elements.saveApiKeyBtn?.addEventListener('click', handleSaveApiKey);

    // 裁剪模態框
    elements.closeCropModal?.addEventListener('click', closeCropModal);
    elements.cancelCropBtn?.addEventListener('click', closeCropModal);
    elements.resetCropBtn?.addEventListener('click', resetCropBox);
    elements.applyCropBtn?.addEventListener('click', handleApplyCrop);

    // 長按開啟設定
    let pressTimer;
    elements.authBtn?.addEventListener('mousedown', () => {
        pressTimer = setTimeout(() => switchScreen('settings'), 1000);
    });
    elements.authBtn?.addEventListener('mouseup', () => clearTimeout(pressTimer));
    elements.authBtn?.addEventListener('mouseleave', () => clearTimeout(pressTimer));
}

// ====================================
// 事件處理函數
// ====================================

/**
 * 處理拍照
 */
async function handleCapture() {
    if (state.isProcessing) return;

    try {
        state.isProcessing = true;
        updateStatus('正在拍攝...', 'processing');

        // 拍攝照片
        const photo = camera.capturePhoto(elements.tempCanvas);
        state.capturedImage = photo;

        // 先顯示原圖
        state.croppedCard = {
            canvas: photo.canvas,
            dataURL: photo.dataURL,
            width: photo.width,
            height: photo.height,
            method: 'original'
        };
        displayCroppedCard(state.croppedCard);
        switchScreen('preview');

        // 自動去背 + 裁切
        updateStatus('正在去背裁切...', 'processing');
        showToast('正在去背 + 智能裁切...', 'info');

        console.log('[Capture] 開始去背，圖片:', photo.width, 'x', photo.height);

        const cropResult = await bgRemover.processImage(photo.canvas, (msg) => {
            updateStatus(msg, 'processing');
        });

        console.log('[Capture] 去背結果:', cropResult.method, cropResult.width, 'x', cropResult.height);

        const originalArea = photo.width * photo.height;
        const croppedArea = cropResult.width * cropResult.height;

        if (cropResult.method !== 'no-crop' && croppedArea < originalArea * 0.95) {
            state.croppedCard = cropResult;
            displayCroppedCard(cropResult);
            showToast(`去背裁切完成（${cropResult.method}）`, 'success');
        } else {
            console.log('[Capture] 去背無效，保持原圖');
            showToast('未偵測到明顯背景，保持原圖', 'info');
        }

        // 執行 OCR
        await performOCR(state.croppedCard.canvas);

    } catch (error) {
        console.error('拍照失敗:', error);
        showToast('拍照失敗: ' + error.message, 'error');
        updateStatus('拍照失敗', 'error');
    } finally {
        state.isProcessing = false;
    }
}

/**
 * 處理拖曳放下
 */
function handleDrop(event) {
    event.preventDefault();
    elements.uploadArea?.classList.remove('drag-over');

    const file = event.dataTransfer?.files?.[0];
    if (!file) return;

    // 驗證檔案類型
    if (!file.type.match(/^image\/(png|jpe?g)$/i)) {
        showToast('請上傳 PNG 或 JPG 圖片', 'error');
        return;
    }

    processUploadedFile(file);
}

/**
 * 處理檔案選擇（從相簿或上傳區）
 */
async function handleFileSelect(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    processUploadedFile(file);
    event.target.value = ''; // 重置 input
}

/**
 * 處理上傳的檔案：去背 → 裁切透明像素 → 預覽
 */
async function processUploadedFile(file) {
    if (state.isProcessing) return;

    try {
        state.isProcessing = true;
        updateStatus('正在處理圖片...', 'processing');

        // 顯示上傳進度
        showUploadProgress(true);
        updateUploadProgress('正在讀取圖片...', 5);

        // 讀取圖片
        const imageData = await loadImageFile(file);
        state.capturedImage = imageData;

        console.log('[Upload] 圖片大小:', imageData.width, 'x', imageData.height);

        // 先顯示原圖
        state.croppedCard = {
            canvas: imageData.canvas,
            dataURL: imageData.dataURL,
            width: imageData.width,
            height: imageData.height,
            method: 'original'
        };

        // 執行去背 + 裁切
        updateUploadProgress('正在去背處理...', 15);
        showToast('正在去背 + 智能裁切...', 'info');

        const cropResult = await bgRemover.processImage(imageData.canvas, (msg, pct) => {
            updateUploadProgress(msg, pct);
        });

        console.log('[Upload] 去背結果:', cropResult.method, cropResult.width, 'x', cropResult.height);

        // 驗證結果
        const originalArea = imageData.width * imageData.height;
        const croppedArea = cropResult.width * cropResult.height;

        if (cropResult.method !== 'no-crop' && croppedArea < originalArea * 0.95) {
            state.croppedCard = cropResult;
            showToast(`去背裁切完成（${cropResult.method}）`, 'success');
            console.log('[Upload] 去背有效');
        } else {
            console.log('[Upload] 去背無效或無變化，保持原圖');
            showToast('未偵測到明顯背景，保持原圖', 'info');
        }

        // 顯示結果
        displayCroppedCard(state.croppedCard);
        switchScreen('preview');
        showUploadProgress(false);

        // 執行 OCR
        await performOCR(state.croppedCard.canvas);

    } catch (error) {
        console.error('處理圖片失敗:', error);
        showToast('處理圖片失敗: ' + error.message, 'error');
        showUploadProgress(false);
    } finally {
        state.isProcessing = false;
        updateStatus('準備就緒', '');
    }
}

/**
 * 上傳進度 UI 控制
 */
function showUploadProgress(show) {
    if (elements.uploadProgress) {
        elements.uploadProgress.style.display = show ? 'block' : 'none';
    }
    if (elements.uploadArea) {
        elements.uploadArea.classList.toggle('processing', show);
    }
}

function updateUploadProgress(message, percent) {
    if (elements.progressFill) {
        elements.progressFill.style.width = `${Math.min(100, percent || 0)}%`;
    }
    if (elements.progressText) {
        elements.progressText.textContent = message || '處理中...';
    }
}

/**
 * 讀取圖片檔案
 */
function loadImageFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = img.width;
                canvas.height = img.height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0);

                resolve({
                    canvas,
                    dataURL: e.target.result,
                    width: img.width,
                    height: img.height
                });
            };
            img.onerror = reject;
            img.src = e.target.result;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

/**
 * 處理切換相機
 */
async function handleSwitchCamera() {
    try {
        await camera.switchCamera();
        showToast('已切換相機', 'success');
    } catch (error) {
        console.error('切換相機失敗:', error);
        showToast('切換相機失敗', 'error');
    }
}

/**
 * 處理 Google 認證
 */
async function handleGoogleAuth() {
    try {
        if (googleAPI.isSignedIn) {
            // 已登入，開啟設定
            switchScreen('settings');
        } else {
            // 未登入，執行登入
            updateStatus('正在連接 Google...', 'processing');
            await googleAPI.signIn();
            updateAuthButton();
            updateAccountInfo();  // 同步更新設定頁面的帳號資訊
            showToast('Google 登入成功！', 'success');
            updateStatus('準備就緒', '');
        }
    } catch (error) {
        console.error('Google 登入失敗:', error);
        showToast('Google 登入失敗', 'error');
        updateStatus('登入失敗', 'error');
    }
}

/**
 * 處理儲存
 */
async function handleSave() {
    if (state.isProcessing) return;

    // 檢查是否已登入
    if (!googleAPI.isSignedIn) {
        showToast('請先登入 Google 帳號', 'error');
        return;
    }

    let uploadResult = null;
    let sheetResult = null;

    try {
        state.isProcessing = true;
        elements.saveBtn.classList.add('loading');
        elements.saveBtn.disabled = true;

        // 取得表單資料
        const cardInfo = {
            name: elements.fieldName.value.trim(),
            title: elements.fieldTitle.value.trim(),
            company: elements.fieldCompany.value.trim(),
            phone: elements.fieldPhone.value.trim(),
            email: elements.fieldEmail.value.trim()
        };

        updateStatus('正在上傳圖片...', 'processing');

        // 上傳圖片到 Drive
        uploadResult = await googleAPI.uploadImage(
            state.croppedCard.dataURL,
            `名片_${cardInfo.name || Date.now()}.jpg`
        );

        updateStatus('正在儲存資料...', 'processing');

        // 寫入 Sheet
        sheetResult = await googleAPI.appendToSheet(cardInfo, uploadResult.downloadUrl);

        // 顯示結果
        if (sheetResult.success) {
            showResult(true, sheetResult, uploadResult);
        } else {
            showResult(false, sheetResult, uploadResult, sheetResult.error);
        }

    } catch (error) {
        console.error('儲存失敗:', error);
        showResult(false, sheetResult, uploadResult, error.message);
    } finally {
        state.isProcessing = false;
        elements.saveBtn.classList.remove('loading');
        elements.saveBtn.disabled = false;
    }
}

/**
 * 處理繼續掃描
 */
function handleScanAnother() {
    // 重置狀態
    state.capturedImage = null;
    state.croppedCard = null;
    state.ocrResult = null;

    // 重置雙面狀態
    state.currentSide = 'front';
    state.frontImage = null;
    state.backImage = null;
    state.frontOCR = null;
    state.backOCR = null;

    // 重置 UI
    resetDualSideUI();

    // 清空表單
    elements.fieldName.value = '';
    elements.fieldTitle.value = '';
    elements.fieldCompany.value = '';
    elements.fieldPhone.value = '';
    elements.fieldEmail.value = '';

    // 重置裁切框
    resetCropBox();

    // 切換回主畫面
    switchScreen('main');
    updateStatus('準備就緒', '');

    // 清空 file input 以便再次選擇同一檔案
    if (elements.fileInput) {
        elements.fileInput.value = '';
    }
}

// ====================================
// 雙面掃描功能
// ====================================

/**
 * 切換正反面顯示
 */
function switchCardSide(side) {
    state.currentSide = side;

    // 更新標籤狀態
    elements.frontTab?.classList.toggle('active', side === 'front');
    elements.backTab?.classList.toggle('active', side === 'back');

    // 更新預覽顯示
    elements.frontPreview?.classList.toggle('active', side === 'front');
    elements.backPreview?.classList.toggle('active', side === 'back');

    // 更新按鈕顯示
    if (side === 'back' && !state.backImage) {
        elements.addBackBtn.style.display = 'flex';
    } else {
        elements.addBackBtn.style.display = 'none';
    }

    console.log('切換至:', side);
}

/**
 * 新增背面
 */
function handleAddBackSide() {
    console.log('[handleAddBackSide] 開始執行');

    // 建立隱藏的檔案輸入並加入 DOM（確保行動端正常觸發）
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.capture = 'environment';
    input.style.position = 'absolute';
    input.style.left = '-9999px';
    input.style.opacity = '0';
    document.body.appendChild(input);

    console.log('[handleAddBackSide] 文件選擇器已建立');

    input.onchange = async (event) => {
        console.log('[handleAddBackSide] 文件已選擇');
        const file = event.target.files?.[0];

        // 清理 input
        document.body.removeChild(input);

        if (!file) {
            console.log('[handleAddBackSide] 沒有選擇文件');
            return;
        }

        try {
            console.log('[handleAddBackSide] 開始處理文件:', file.name);
            showToast('正在處理背面圖片...', 'info');
            updateStatus('正在處理背面...', 'processing');

            // 讀取圖片
            const imageData = await loadImageFile(file);
            state.backImage = imageData;
            console.log('[handleAddBackSide] 圖片已讀取');

            // 先顯示背面圖片（立即反饋）
            displayBackImage(imageData);

            // 切換到背面標籤
            switchCardSide('back');

            showToast('背面圖片已載入！', 'success');
            updateStatus('正在辨識背面文字...', 'processing');

            // 背景執行 OCR（不阻塞 UI）
            performBackOCR(imageData.canvas).then(() => {
                mergeOCRResults();
                updateStatus('辨識完成', '');
                console.log('[handleAddBackSide] OCR 完成');
            }).catch(error => {
                console.error('[handleAddBackSide] OCR 失敗:', error);
            });

        } catch (error) {
            console.error('[handleAddBackSide] 處理失敗:', error);
            showToast('處理背面失敗: ' + error.message, 'error');
            updateStatus('處理失敗', 'error');
        }
    };

    // 處理取消選擇
    input.oncancel = () => {
        console.log('[handleAddBackSide] 使用者取消選擇');
        document.body.removeChild(input);
    };

    // 點擊觸發文件選擇
    console.log('[handleAddBackSide] 觸發文件選擇器');
    input.click();
}

/**
 * 顯示背面圖片
 */
function displayBackImage(imageData) {
    const canvas = elements.backCardCanvas;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    canvas.width = imageData.width;
    canvas.height = imageData.height;
    ctx.drawImage(imageData.canvas, 0, 0);

    // 隱藏佔位符，顯示 canvas
    if (elements.backPlaceholder) {
        elements.backPlaceholder.style.display = 'none';
    }
    canvas.style.display = 'block';

    // 顯示背面徽章
    if (elements.backBadge) {
        elements.backBadge.style.display = 'flex';
    }

    // 隱藏新增按鈕
    if (elements.addBackBtn) {
        elements.addBackBtn.style.display = 'none';
    }
}

/**
 * 執行背面 OCR
 */
async function performBackOCR(canvas) {
    try {
        updateStatus('正在辨識背面...', 'processing');

        const result = await ocrProcessor.recognize(canvas);
        state.backOCR = result;

        console.log('背面 OCR 結果:', result);

    } catch (error) {
        console.error('背面 OCR 失敗:', error);
    }
}

/**
 * 合併正反面 OCR 結果
 */
function mergeOCRResults() {
    const frontParsed = state.frontOCR?.parsed || state.ocrResult?.parsed || {};
    const backParsed = state.backOCR?.parsed || {};

    // 優先使用正面資料，背面補充
    const merged = {
        name: frontParsed.name || backParsed.name || '',
        title: frontParsed.title || backParsed.title || '',
        company: frontParsed.company || backParsed.company || '',
        phone: frontParsed.phone || backParsed.phone || '',
        email: frontParsed.email || backParsed.email || ''
    };

    console.log('合併 OCR 結果:', merged);

    // 填入表單
    fillFormWithOCRResult(merged);
}

/**
 * 重置雙面 UI
 */
function resetDualSideUI() {
    // 重置標籤
    elements.frontTab?.classList.add('active');
    elements.backTab?.classList.remove('active');

    // 重置預覽
    elements.frontPreview?.classList.add('active');
    elements.backPreview?.classList.remove('active');

    // 重置背面佔位符
    if (elements.backPlaceholder) {
        elements.backPlaceholder.style.display = 'flex';
    }
    if (elements.backCardCanvas) {
        elements.backCardCanvas.style.display = 'none';
    }
    if (elements.backBadge) {
        elements.backBadge.style.display = 'none';
    }
    if (elements.addBackBtn) {
        elements.addBackBtn.style.display = 'flex';
    }
}

/**
 * 從 URL 或純 ID 中提取 Google ID
 * @param {string} input - 使用者輸入（可能是 URL 或純 ID）
 * @param {'sheet'|'folder'} type - 類型：sheet 或 folder
 * @returns {string|null} 提取的 ID
 */
function extractIdFromUrl(input, type) {
    if (!input) return null;

    const trimmed = input.trim();
    if (!trimmed) return null;

    // 如果是 URL，嘗試提取 ID
    if (trimmed.includes('google.com')) {
        if (type === 'sheet') {
            // Google Sheets URL 格式：
            // https://docs.google.com/spreadsheets/d/{ID}/edit
            const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
            if (match) return match[1];
        } else if (type === 'folder') {
            // Google Drive 資料夾 URL 格式：
            // https://drive.google.com/drive/folders/{ID}
            const match = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
            if (match) return match[1];
        }
    }

    // 如果不是 URL 或無法解析，假設是純 ID
    return trimmed;
}

/**
 * 處理儲存設定
 */
function handleSaveSettings() {
    const sheetInput = elements.sheetIdInput.value.trim();
    const folderInput = elements.folderIdInput.value.trim();

    // 從 URL 或純 ID 提取實際 ID
    const sheetId = extractIdFromUrl(sheetInput, 'sheet');
    const folderId = extractIdFromUrl(folderInput, 'folder');

    googleAPI.setSheetId(sheetId || null);
    googleAPI.setFolderId(folderId || null);

    showToast('設定已儲存', 'success');
}

// ====================================
// OpenAI API Key 設定
// ====================================

/**
 * 切換 API Key 顯示/隱藏
 */
function handleToggleApiKeyVisibility() {
    const input = elements.openaiApiKeyInput;
    const btn = elements.toggleApiKeyVisibility;

    if (!input || !btn) return;

    if (input.type === 'password') {
        input.type = 'text';
        btn.textContent = '🙈';
        btn.title = '隱藏 API Key';
    } else {
        input.type = 'password';
        btn.textContent = '👁️';
        btn.title = '顯示 API Key';
    }
}

/**
 * 測試 API Key 是否有效
 */
async function handleTestApiKey() {
    const apiKey = elements.openaiApiKeyInput?.value?.trim();

    if (!apiKey) {
        showToast('請先輸入 API Key', 'error');
        return;
    }

    // 更新按鈕狀態
    const btn = elements.testApiKeyBtn;
    const originalText = btn.textContent;
    btn.textContent = '⏳ 測試中...';
    btn.disabled = true;

    try {
        const result = await ocrProcessor.testApiKey(apiKey);

        if (result.success) {
            showToast('✅ ' + result.message, 'success');
            updateOCRStatus('ready', '✅', 'API Key 有效，可正常使用 OpenAI Vision');
        } else {
            showToast('❌ ' + result.message, 'error');
            updateOCRStatus('error', '❌', result.message);
        }
    } catch (error) {
        showToast('測試失敗: ' + error.message, 'error');
        updateOCRStatus('error', '❌', error.message);
    } finally {
        btn.textContent = originalText;
        btn.disabled = false;
    }
}

/**
 * 儲存 API Key
 */
function handleSaveApiKey() {
    const apiKey = elements.openaiApiKeyInput?.value?.trim();

    if (!apiKey) {
        showToast('請先輸入 API Key', 'error');
        return;
    }

    if (!apiKey.startsWith('sk-')) {
        showToast('API Key 格式不正確，應以 sk- 開頭', 'error');
        return;
    }

    const success = ocrProcessor.saveApiKey(apiKey);

    if (success) {
        showToast('💾 API Key 已儲存！', 'success');
        updateOCRStatus('ready', '✅', 'OpenAI Vision 已設定，將使用 AI 辨識');
    } else {
        showToast('儲存失敗', 'error');
    }
}

/**
 * 更新 OCR 狀態顯示
 */
function updateOCRStatus(status, icon, message) {
    const statusEl = elements.ocrStatus;
    if (!statusEl) return;

    const iconEl = statusEl.querySelector('.status-icon');
    const textEl = statusEl.querySelector('.status-text');

    if (iconEl) iconEl.textContent = icon;
    if (textEl) textEl.textContent = message;

    // 更新樣式
    statusEl.className = 'ocr-status';
    statusEl.classList.add(`ocr-status-${status}`);
}

/**
 * 載入已儲存的 API Key 到輸入框
 */
function loadSavedApiKey() {
    const savedKey = localStorage.getItem('openai_api_key');
    if (savedKey && elements.openaiApiKeyInput) {
        // 只顯示前 7 個字元和後 4 個字元，中間用 *** 代替
        elements.openaiApiKeyInput.value = savedKey;
    }

    // 更新 OCR 狀態
    const ocrStatus = ocrProcessor.getStatus();
    updateOCRStatus(
        ocrStatus.status,
        ocrStatus.icon,
        ocrStatus.message
    );
}


/**
 * 處理 Google 登出
 */
function handleGoogleSignout() {
    googleAPI.signOut();
    updateAuthButton();
    updateAccountInfo();
    showToast('已登出 Google', 'success');
    switchScreen('main');
}

// ====================================
// OCR 處理
// ====================================

/**
 * 執行 OCR 辨識
 */
async function performOCR(canvas) {
    try {
        updateStatus('正在辨識文字...', 'processing');
        showToast('正在進行文字辨識...', 'info');

        // 確保 OCR 已初始化
        if (!ocrProcessor.isReady) {
            updateStatus('正在載入 OCR 引擎...', 'processing');
            await ocrProcessor.init((progress, status) => {
                updateStatus(`載入中: ${status} (${Math.round(progress * 100)}%)`, 'processing');
            });
        }

        // 執行辨識
        updateStatus('正在分析圖片...', 'processing');
        const result = await ocrProcessor.recognize(canvas);
        state.ocrResult = result;
        state.frontOCR = result;  // 同時儲存為正面 OCR 結果

        console.log('OCR 結果:', result);

        // 填入表單
        fillFormWithOCRResult(result.parsed);

        updateStatus('辨識完成', '');
        showToast('文字辨識完成！', 'success');

    } catch (error) {
        console.error('OCR 辨識失敗:', error);
        updateStatus('辨識失敗，請手動輸入', 'error');
        showToast('OCR 辨識失敗，請手動輸入資料', 'error');
    }
}

/**
 * 將 OCR 結果填入表單
 */
function fillFormWithOCRResult(parsed) {
    if (parsed.name) elements.fieldName.value = parsed.name;
    if (parsed.title) elements.fieldTitle.value = parsed.title;
    if (parsed.company) elements.fieldCompany.value = parsed.company;
    if (parsed.phone) elements.fieldPhone.value = parsed.phone;
    if (parsed.email) elements.fieldEmail.value = parsed.email;
}

// ====================================
// 裁剪功能
// ====================================

// 裁切框狀態
const cropState = {
    box: { x: 0, y: 0, width: 0, height: 0 },
    isDragging: false,
    dragHandle: null,
    startX: 0,
    startY: 0,
    startBox: null,
    scale: 1
};

/**
 * 顯示裁剪後的名片
 */
function displayCroppedCard(cropResult) {
    const canvas = elements.croppedCardCanvas;
    const ctx = canvas.getContext('2d');

    canvas.width = cropResult.canvas.width;
    canvas.height = cropResult.canvas.height;
    ctx.drawImage(cropResult.canvas, 0, 0);
}

/**
 * 處理自動裁切按鈕（使用去背 + 裁切）
 */
async function handleAutoCrop() {
    if (!state.capturedImage || state.isProcessing) return;

    try {
        state.isProcessing = true;
        updateStatus('正在自動裁切...', 'processing');
        showToast('正在去背 + 智能裁切...', 'info');

        console.log('[AutoCrop] 原始圖片尺寸:', state.capturedImage.canvas.width, 'x', state.capturedImage.canvas.height);

        // 使用去背模組
        const cropResult = await bgRemover.processImage(state.capturedImage.canvas, (msg) => {
            updateStatus(msg, 'processing');
        });

        state.croppedCard = cropResult;

        console.log('[AutoCrop] 裁切結果 method:', cropResult.method);
        console.log('[AutoCrop] 裁切後尺寸:', cropResult.width, 'x', cropResult.height);

        displayCroppedCard(cropResult);

        // 重新執行 OCR
        await performOCR(cropResult.canvas);

        showToast(`自動裁切完成（${cropResult.method}）`, 'success');
        updateStatus('裁切完成', '');

    } catch (error) {
        console.error('自動裁切失敗:', error);
        showToast('自動裁切失敗', 'error');
    } finally {
        state.isProcessing = false;
    }
}

/**
 * 開啟手動裁剪模態框
 */
function openCropModal() {
    if (!state.capturedImage) return;

    const canvas = elements.cropCanvas;
    const container = elements.cropContainer;
    const ctx = canvas.getContext('2d');

    // 計算顯示比例
    const containerWidth = container.clientWidth - 32; // padding
    const imgWidth = state.capturedImage.canvas.width;
    const imgHeight = state.capturedImage.canvas.height;

    // 設定 canvas 大小（保持原始比例但適應容器）
    const displayWidth = Math.min(containerWidth, imgWidth);
    const displayHeight = (displayWidth / imgWidth) * imgHeight;

    canvas.style.width = displayWidth + 'px';
    canvas.style.height = displayHeight + 'px';
    canvas.width = imgWidth;
    canvas.height = imgHeight;

    // 計算縮放比例
    cropState.scale = imgWidth / displayWidth;

    // 繪製原始圖片
    ctx.drawImage(state.capturedImage.canvas, 0, 0);

    // 初始化裁切框（預設為整張圖片 100%）
    // 讓使用者可以從完整圖片開始調整
    let boxWidth = displayWidth;
    let boxHeight = displayHeight;

    cropState.box = {
        x: 0,
        y: 0,
        width: boxWidth,
        height: boxHeight
    };

    updateCropBoxUI();

    // 綁定拖拽事件
    initCropDragEvents();

    elements.cropModal.classList.add('show');
}

/**
 * 更新裁切框 UI
 */
function updateCropBoxUI() {
    const box = elements.cropBox;
    if (!box) return;

    box.style.left = cropState.box.x + 'px';
    box.style.top = cropState.box.y + 'px';
    box.style.width = cropState.box.width + 'px';
    box.style.height = cropState.box.height + 'px';
}

/**
 * 初始化裁切框拖拽事件
 */
function initCropDragEvents() {
    const box = elements.cropBox;
    const container = elements.cropContainer;

    if (!box || !container) return;

    // 移除舊事件
    box.onmousedown = null;
    box.ontouchstart = null;

    // 取得裁切框內的所有控制點
    const handles = box.querySelectorAll('.crop-handle, .crop-edge');

    handles.forEach(handle => {
        handle.onmousedown = (e) => startDrag(e, handle.dataset.handle);
        handle.ontouchstart = (e) => startDrag(e, handle.dataset.handle);
    });

    // 裁切框本身可拖動（移動整個框）
    box.onmousedown = (e) => {
        if (e.target === box) startDrag(e, 'move');
    };
    box.ontouchstart = (e) => {
        if (e.target === box) startDrag(e, 'move');
    };

    // 全域滑鼠事件
    document.onmousemove = handleDrag;
    document.onmouseup = stopDrag;
    document.ontouchmove = handleDrag;
    document.ontouchend = stopDrag;
}

/**
 * 開始拖拽
 */
function startDrag(e, handleType) {
    e.preventDefault();
    e.stopPropagation();

    const touch = e.touches ? e.touches[0] : e;

    cropState.isDragging = true;
    cropState.dragHandle = handleType;
    cropState.startX = touch.clientX;
    cropState.startY = touch.clientY;
    cropState.startBox = { ...cropState.box };
}

/**
 * 處理拖拽
 */
function handleDrag(e) {
    if (!cropState.isDragging) return;

    const touch = e.touches ? e.touches[0] : e;
    const deltaX = touch.clientX - cropState.startX;
    const deltaY = touch.clientY - cropState.startY;

    const canvas = elements.cropCanvas;
    const maxWidth = canvas.offsetWidth;
    const maxHeight = canvas.offsetHeight;

    const minSize = 50; // 最小裁切框大小

    let { x, y, width, height } = cropState.startBox;

    switch (cropState.dragHandle) {
        case 'move':
            x = Math.max(0, Math.min(maxWidth - width, x + deltaX));
            y = Math.max(0, Math.min(maxHeight - height, y + deltaY));
            break;

        case 'tl': // 左上角
            x = Math.max(0, Math.min(x + width - minSize, x + deltaX));
            y = Math.max(0, Math.min(y + height - minSize, y + deltaY));
            width = cropState.startBox.x + cropState.startBox.width - x;
            height = cropState.startBox.y + cropState.startBox.height - y;
            break;

        case 'tr': // 右上角
            width = Math.max(minSize, Math.min(maxWidth - x, width + deltaX));
            y = Math.max(0, Math.min(y + height - minSize, y + deltaY));
            height = cropState.startBox.y + cropState.startBox.height - y;
            break;

        case 'bl': // 左下角
            x = Math.max(0, Math.min(x + width - minSize, x + deltaX));
            width = cropState.startBox.x + cropState.startBox.width - x;
            height = Math.max(minSize, Math.min(maxHeight - y, height + deltaY));
            break;

        case 'br': // 右下角
            width = Math.max(minSize, Math.min(maxWidth - x, width + deltaX));
            height = Math.max(minSize, Math.min(maxHeight - y, height + deltaY));
            break;

        case 't': // 上邊
            y = Math.max(0, Math.min(y + height - minSize, y + deltaY));
            height = cropState.startBox.y + cropState.startBox.height - y;
            break;

        case 'b': // 下邊
            height = Math.max(minSize, Math.min(maxHeight - y, height + deltaY));
            break;

        case 'l': // 左邊
            x = Math.max(0, Math.min(x + width - minSize, x + deltaX));
            width = cropState.startBox.x + cropState.startBox.width - x;
            break;

        case 'r': // 右邊
            width = Math.max(minSize, Math.min(maxWidth - x, width + deltaX));
            break;
    }

    cropState.box = { x, y, width, height };
    updateCropBoxUI();
}

/**
 * 停止拖拽
 */
function stopDrag() {
    cropState.isDragging = false;
    cropState.dragHandle = null;
}

/**
 * 重置裁切框
 */
function resetCropBox() {
    const canvas = elements.cropCanvas;
    const displayWidth = canvas.offsetWidth;
    const displayHeight = canvas.offsetHeight;

    // 重置為整張圖片 100%
    cropState.box = {
        x: 0,
        y: 0,
        width: displayWidth,
        height: displayHeight
    };

    updateCropBoxUI();
    showToast('已重置裁切框', 'info');
}

/**
 * 關閉裁剪模態框
 */
function closeCropModal() {
    elements.cropModal.classList.remove('show');

    // 清除事件
    document.onmousemove = null;
    document.onmouseup = null;
    document.ontouchmove = null;
    document.ontouchend = null;
}

/**
 * 套用手動裁剪
 */
async function handleApplyCrop() {
    if (!state.capturedImage) {
        closeCropModal();
        return;
    }

    try {
        updateStatus('正在裁切...', 'processing');

        // 計算實際裁切座標（根據縮放比例）
        const scale = cropState.scale;
        const cropX = Math.round(cropState.box.x * scale);
        const cropY = Math.round(cropState.box.y * scale);
        const cropWidth = Math.round(cropState.box.width * scale);
        const cropHeight = Math.round(cropState.box.height * scale);

        // 創建裁切後的 Canvas
        const resultCanvas = document.createElement('canvas');
        resultCanvas.width = cropWidth;
        resultCanvas.height = cropHeight;
        const ctx = resultCanvas.getContext('2d');

        // 繪製裁切區域
        ctx.drawImage(
            state.capturedImage.canvas,
            cropX, cropY, cropWidth, cropHeight,
            0, 0, cropWidth, cropHeight
        );

        // 更新狀態
        state.croppedCard = {
            canvas: resultCanvas,
            dataURL: resultCanvas.toDataURL('image/jpeg', 0.9),
            width: cropWidth,
            height: cropHeight,
            method: 'manual'
        };

        // 顯示結果
        displayCroppedCard(state.croppedCard);

        closeCropModal();

        // 重新執行 OCR
        await performOCR(resultCanvas);

        showToast('裁切完成！', 'success');
        updateStatus('裁切完成', '');

    } catch (error) {
        console.error('手動裁切失敗:', error);
        showToast('裁切失敗', 'error');
        closeCropModal();
    }
}

// ====================================
// UI 輔助函數
// ====================================

/**
 * 切換畫面
 */
function switchScreen(screenName) {
    // 隱藏所有畫面
    document.querySelectorAll('.screen').forEach(screen => {
        screen.classList.remove('active');
    });

    // 顯示目標畫面
    const targetScreen = document.getElementById(`${screenName}-screen`);
    if (targetScreen) {
        targetScreen.classList.add('active');
        state.currentScreen = screenName;
    }

    // 如果進入設定畫面，載入 API Key 和狀態，並更新帳號資訊
    if (screenName === 'settings') {
        loadSavedApiKey();
        updateAccountInfo();  // 確保設定頁面正確顯示 Google 登入狀態
    }
}

/**
 * 更新載入狀態文字
 */
function updateLoadingStatus(text) {
    if (elements.loadingText) {
        elements.loadingText.textContent = text;
    }
}

/**
 * 更新狀態列
 */
function updateStatus(text, type = '') {
    if (elements.statusText) {
        elements.statusText.textContent = text;
    }
    if (elements.statusBar) {
        elements.statusBar.className = 'status-bar';
        if (type) {
            elements.statusBar.classList.add(type);
        }
    }
}

/**
 * 更新認證按鈕狀態
 */
function updateAuthButton() {
    if (!elements.authBtn || !elements.authText) return;

    if (googleAPI.isSignedIn) {
        elements.authBtn.classList.add('signed-in');
        const name = googleAPI.userInfo?.name || 'Google 帳號';
        elements.authText.textContent = name;
    } else {
        elements.authBtn.classList.remove('signed-in');
        elements.authText.textContent = '登入 Google';
    }
}

/**
 * 更新帳號資訊
 */
function updateAccountInfo() {
    if (!elements.googleAccountInfo) return;

    if (googleAPI.isSignedIn && googleAPI.userInfo) {
        elements.googleAccountInfo.classList.add('signed-in');
        elements.googleAccountInfo.innerHTML = `
            <img src="${googleAPI.userInfo.picture}" alt="頭像">
            <div class="account-details">
                <span class="account-name">${googleAPI.userInfo.name}</span>
                <span class="account-email">${googleAPI.userInfo.email}</span>
            </div>
        `;
        if (elements.googleSignoutBtn) {
            elements.googleSignoutBtn.style.display = 'block';
        }
    } else {
        elements.googleAccountInfo.classList.remove('signed-in');
        elements.googleAccountInfo.innerHTML = '<p>尚未登入</p>';
        if (elements.googleSignoutBtn) {
            elements.googleSignoutBtn.style.display = 'none';
        }
    }
}

/**
 * 載入儲存的設定
 */
function loadSavedSettings() {
    if (elements.sheetIdInput && googleAPI.sheetId) {
        elements.sheetIdInput.value = googleAPI.sheetId;
    }
    if (elements.folderIdInput && googleAPI.folderId) {
        elements.folderIdInput.value = googleAPI.folderId;
    }

    // 載入 OpenAI API Key 設定
    loadSavedApiKey();
}

/**
 * 顯示結果
 */
/**
 * 顯示結果
 */
function showResult(success, sheetResult, uploadResult, errorMessage = '') {
    switchScreen('result');

    const resultIcon = document.querySelector('.result-icon');
    const resultTitle = document.querySelector('.result-content h2');
    const resultMessage = document.querySelector('.result-message');
    const sheetsStatus = document.querySelectorAll('.item-status')[0];
    const driveStatus = document.querySelectorAll('.item-status')[1];

    if (success) {
        resultIcon.className = 'result-icon success';
        resultIcon.textContent = '✓';
        resultTitle.textContent = '儲存成功！';
        resultMessage.textContent = '名片資料已成功儲存';
    } else {
        resultIcon.className = 'result-icon error';
        resultIcon.textContent = '✕';
        resultTitle.textContent = '儲存未完全成功';
        resultMessage.textContent = errorMessage || '部分項目儲存失敗，請檢查下方狀態';
    }

    // 更新 Sheet 狀態
    if (sheetResult && sheetResult.success) {
        sheetsStatus.className = 'item-status success';
        sheetsStatus.textContent = '已儲存';

        // 更新 Sheet 連結
        if (elements.viewSheetBtn && sheetResult.sheetUrl) {
            elements.viewSheetBtn.href = sheetResult.sheetUrl;
        }
    } else {
        sheetsStatus.className = 'item-status error';
        sheetsStatus.textContent = '失敗';
    }

    // 更新 Drive 狀態 (uploadImage 返回 fileId 而非 id)
    if (uploadResult && (uploadResult.fileId || uploadResult.success)) {
        driveStatus.className = 'item-status success';
        driveStatus.textContent = '已上傳';
    } else {
        driveStatus.className = 'item-status error';
        driveStatus.textContent = '失敗';
    }

    updateStatus(success ? '儲存完成' : '儲存結束 (有錯誤)', success ? '' : 'error');
}

/**
 * 顯示 Toast 通知
 */
function showToast(message, type = 'info') {
    if (!elements.toast) return;

    const icons = {
        success: '✓',
        error: '✕',
        info: 'ℹ',
        warning: '⚠'
    };

    elements.toastIcon.textContent = icons[type] || icons.info;
    elements.toastMessage.textContent = message;

    elements.toast.className = `toast ${type}`;
    elements.toast.classList.add('show');

    setTimeout(() => {
        elements.toast.classList.remove('show');
    }, 3000);
}

/**
 * 延遲函數
 */
function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// ====================================
// 啟動應用程式
// ====================================
document.addEventListener('DOMContentLoaded', init);

// 匯出給除錯用
window.cardScanner = {
    state,
    camera,
    cardDetector,
    ocrProcessor,
    googleAPI
};

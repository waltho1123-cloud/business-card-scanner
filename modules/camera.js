/**
 * 相機模組 - Camera Module
 * 處理手機相機存取、拍照功能
 */

class CameraManager {
    constructor() {
        this.stream = null;
        this.videoElement = null;
        this.facingMode = 'environment'; // 預設使用後置相機
        this.isReady = false;
    }

    /**
     * 初始化相機
     * @param {HTMLVideoElement} videoElement - 視訊元素
     * @returns {Promise<boolean>} 是否成功初始化
     */
    async init(videoElement) {
        this.videoElement = videoElement;
        return this.startCamera();
    }

    /**
     * 啟動相機
     * @returns {Promise<boolean>} 是否成功啟動
     */
    async startCamera() {
        try {
            // 先停止現有串流
            this.stopCamera();

            // 相機設定
            const constraints = {
                video: {
                    facingMode: this.facingMode,
                    width: { ideal: 1920 },
                    height: { ideal: 1080 },
                    aspectRatio: { ideal: 16 / 9 }
                },
                audio: false
            };

            // 取得相機權限並啟動
            this.stream = await navigator.mediaDevices.getUserMedia(constraints);
            this.videoElement.srcObject = this.stream;
            
            // 等待視訊載入
            await new Promise((resolve) => {
                this.videoElement.onloadedmetadata = () => {
                    this.videoElement.play();
                    resolve();
                };
            });

            this.isReady = true;
            console.log('相機已啟動', {
                width: this.videoElement.videoWidth,
                height: this.videoElement.videoHeight
            });

            return true;
        } catch (error) {
            console.error('相機啟動失敗:', error);
            this.isReady = false;
            throw error;
        }
    }

    /**
     * 停止相機
     */
    stopCamera() {
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
            this.stream = null;
        }
        this.isReady = false;
    }

    /**
     * 切換前後相機
     * @returns {Promise<boolean>} 是否成功切換
     */
    async switchCamera() {
        this.facingMode = this.facingMode === 'environment' ? 'user' : 'environment';
        return this.startCamera();
    }

    /**
     * 拍攝照片
     * @param {HTMLCanvasElement} canvas - 用於繪製照片的 Canvas
     * @returns {Object} 包含 canvas 和圖片資料的物件
     */
    capturePhoto(canvas) {
        if (!this.isReady || !this.videoElement) {
            throw new Error('相機尚未準備就緒');
        }

        const video = this.videoElement;
        const ctx = canvas.getContext('2d');

        // 設定 Canvas 大小為視訊解析度
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;

        // 繪製視訊畫面到 Canvas
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        // 取得圖片資料
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const dataURL = canvas.toDataURL('image/jpeg', 0.9);

        return {
            canvas,
            imageData,
            dataURL,
            width: canvas.width,
            height: canvas.height
        };
    }

    /**
     * 檢查是否支援相機
     * @returns {boolean} 是否支援
     */
    static isSupported() {
        return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    }

    /**
     * 取得可用的相機列表
     * @returns {Promise<Array>} 相機設備列表
     */
    static async getAvailableCameras() {
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            return devices.filter(device => device.kind === 'videoinput');
        } catch (error) {
            console.error('無法取得相機列表:', error);
            return [];
        }
    }
}

export default CameraManager;

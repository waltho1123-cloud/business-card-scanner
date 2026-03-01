/**
 * 名片偵測與裁剪模組 - Card Detector Module
 * 使用 OpenCV.js 進行名片偵測與透視變換裁切
 *
 * NOTE: 核心策略是利用名片通常為白色/亮色的特性，
 * 透過亮度閾值分割將名片從較暗的背景中分離出來，
 * 再使用 minAreaRect 取得最小旋轉外接矩形進行裁切。
 */

class CardDetector {
    static VERSION = '20260301g-angle-fix';

    constructor() {
        this.isReady = false;
        this.cv = null;
        console.log('%c[CardDetector] 版本: ' + CardDetector.VERSION, 'color: red; font-size: 16px; font-weight: bold');
    }

    /**
     * 初始化 OpenCV
     * @returns {Promise<boolean>} 是否成功初始化
     */
    async init() {
        return new Promise((resolve) => {
            if (typeof cv !== 'undefined' && cv.Mat) {
                this.cv = cv;
                this.isReady = true;
                console.log('OpenCV.js 已就緒');
                resolve(true);
                return;
            }

            const checkInterval = setInterval(() => {
                if (typeof cv !== 'undefined' && cv.Mat) {
                    clearInterval(checkInterval);
                    this.cv = cv;
                    this.isReady = true;
                    console.log('OpenCV.js 載入完成');
                    resolve(true);
                }
            }, 100);

            setTimeout(() => {
                clearInterval(checkInterval);
                if (!this.isReady) {
                    console.warn('OpenCV.js 載入超時，將使用備用方案');
                    resolve(false);
                }
            }, 30000);
        });
    }

    /**
     * 偵測名片邊緣並自動裁剪
     * NOTE: 策略順序：
     *   1. GPT-4o Vision AI 偵測（最可靠，不受背景影響）
     *   2. Canny 邊緣偵測（本地 fallback）
     *   3. 亮度閾值分割（深色背景適用）
     *   4. bounding rect（最後手段）
     * @param {HTMLCanvasElement} sourceCanvas - 原始圖片 Canvas
     * @param {string|null} apiKey - OpenAI API Key（可選，有則使用 AI 偵測）
     * @returns {Promise<Object>} 裁剪結果
     */
    async detectAndCrop(sourceCanvas, apiKey = null) {
        if (!this.isReady) {
            console.warn('[CardDetector] OpenCV 未就緒，使用 Canvas 備用裁切');
            return this.canvasFallbackCrop(sourceCanvas);
        }

        try {
            const cv = this.cv;
            const src = cv.imread(sourceCanvas);
            const imageDataURL = sourceCanvas.toDataURL('image/jpeg', 0.85);

            console.log('[CardDetector] 開始偵測，圖片尺寸:', src.cols, 'x', src.rows);

            // 策略 1（最佳）：使用 GPT-4o Vision AI 偵測名片角點
            if (apiKey) {
                try {
                    console.log('[CardDetector] 使用 GPT-4o Vision AI 偵測角點...');
                    const aiResult = await this._detectWithAI(cv, src, imageDataURL, apiKey);
                    if (aiResult) {
                        src.delete();
                        return aiResult;
                    }
                } catch (aiError) {
                    console.warn('[CardDetector] AI 偵測失敗，使用本地 CV fallback:', aiError.message);
                }
            } else {
                console.log('[CardDetector] 無 API Key，跳過 AI 偵測');
            }

            // 策略 2：Canny 邊緣偵測（本地 fallback）
            let result = this._detectByEdge(cv, src);

            if (!result) {
                // 策略 3：亮度閾值分割
                console.log('[CardDetector] 邊緣偵測失敗，嘗試亮度分割');
                result = this._detectByBrightness(cv, src);
            }

            if (!result) {
                // 策略 4：最大輪廓的 bounding rect
                console.log('[CardDetector] 亮度分割失敗，使用 bounding rect');
                result = this._detectByBoundingRect(cv, src);
            }

            src.delete();
            return result;

        } catch (error) {
            console.error('[CardDetector] 偵測失敗:', error);
            return this.canvasFallbackCrop(sourceCanvas);
        }
    }

    /**
     * 使用 GPT-4o Vision API 偵測名片四角座標
     * NOTE: AI 理解圖片語義，能分辨「名片」和「桌布」，
     *       不受亮度/紋理/陰影影響，是最可靠的偵測方式。
     * @param {Object} cv - OpenCV 實例
     * @param {cv.Mat} src - 原始圖片 Mat
     * @param {string} imageDataURL - 圖片 base64 DataURL
     * @param {string} apiKey - OpenAI API Key
     * @returns {Promise<Object|null>} 裁切結果或 null
     */
    async _detectWithAI(cv, src, imageDataURL, apiKey) {
        const imgW = src.cols;
        const imgH = src.rows;

        // ========== GPT-4o 改用 orientation + tilt 策略 ==========
        // NOTE: 舊 prompt 用 angle（0~360°），GPT-4o 對直拍照片統一回 90°，
        //       導致精確傾斜角遺失。改為分開問：
        //       1. orientation（H/V）= 簡單二選一，GPT-4o 很準
        //       2. tilt（-45~+45°）= 小角度，GPT-4o 更擅長估計
        //       w/h 改為圖片座標的水平/垂直跨度，避免「長邊比例是寬還是高」的歧義。
        const prompt = `You are a precision document scanner AI. This image is ${imgW}x${imgH} pixels.

Find the rectangular card or paper document in the photo. Return:
- cx, cy: center of the card. cx = fraction of image width, cy = fraction of image height (0.0-1.0)
- w: horizontal span of the card in the image, as fraction of image WIDTH (0.0-1.0)
- h: vertical span of the card in the image, as fraction of image HEIGHT (0.0-1.0)
- orientation: "H" if the card's longer edge is more horizontal in the image, "V" if more vertical
- tilt: small rotation angle from the nearest axis, in degrees (-45 to +45). 0 = perfectly aligned. Positive = clockwise. CRITICAL: measure precisely by looking at both long edges - even 2-3 degrees matters for scanning!

Add ~3% margin to w and h to ensure no content is cut.

Return ONLY valid JSON:
{"cx":0.50,"cy":0.45,"w":0.35,"h":0.55,"orientation":"V","tilt":-3}`;

        const response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model: 'gpt-4o',
                messages: [{
                    role: 'user',
                    content: [
                        { type: 'text', text: prompt },
                        { type: 'image_url', image_url: { url: imageDataURL, detail: 'high' } }
                    ]
                }],
                max_tokens: 150,
                temperature: 0
            })
        });

        if (!response.ok) {
            const error = await response.json();
            throw new Error(`OpenAI API 錯誤: ${error.error?.message || response.statusText}`);
        }

        const data = await response.json();
        let content = data.choices?.[0]?.message?.content || '';
        console.log('[CardDetector][AI] GPT-4o 回應:', content);

        content = content.trim();
        if (content.startsWith('```json')) content = content.slice(7);
        if (content.startsWith('```')) content = content.slice(3);
        if (content.endsWith('```')) content = content.slice(0, -3);
        content = content.trim();

        const info = JSON.parse(content);

        // 轉換為像素座標
        const cxPx = info.cx * imgW;
        const cyPx = info.cy * imgH;
        const bboxW = info.w * imgW;  // 圖片中的水平跨度（像素）
        const bboxH = info.h * imgH;  // 圖片中的垂直跨度（像素）

        // 根據方向判定名片的長短邊
        // orientation=V 時：長邊=垂直跨度(bboxH)，短邊=水平跨度(bboxW)
        // orientation=H 時：長邊=水平跨度(bboxW)，短邊=垂直跨度(bboxH)
        const isVertical = info.orientation === 'V';
        const cardLong = isVertical ? bboxH : bboxW;
        const cardShort = isVertical ? bboxW : bboxH;

        // 計算實際角度 = 基礎方向 + 微小傾斜
        const baseAngle = isVertical ? 90 : 0;
        const tilt = info.tilt || 0;
        const angleDeg = baseAngle + tilt;
        const angleRad = angleDeg * Math.PI / 180;

        console.log(`[CardDetector][AI] bbox=${Math.round(bboxW)}x${Math.round(bboxH)}, orientation=${info.orientation}, tilt=${tilt}°, totalAngle=${angleDeg}°`);
        console.log(`[CardDetector][AI] cardLong=${Math.round(cardLong)}, cardShort=${Math.round(cardShort)}, center=(${Math.round(cxPx)},${Math.round(cyPx)})`);

        // 用長短邊 + 角度計算 4 個旋轉角點
        // 未旋轉時(angle=0)：長邊=水平(hw), 短邊=垂直(hh)
        const cos = Math.cos(angleRad);
        const sin = Math.sin(angleRad);
        const hw = cardLong / 2;
        const hh = cardShort / 2;

        const offsets = [
            { dx: -hw, dy: -hh }, // TL
            { dx:  hw, dy: -hh }, // TR
            { dx:  hw, dy:  hh }, // BR
            { dx: -hw, dy:  hh }, // BL
        ];

        const corners = offsets.map(({ dx, dy }) => ({
            x: Math.max(0, Math.min(imgW - 1, cxPx + dx * cos - dy * sin)),
            y: Math.max(0, Math.min(imgH - 1, cyPx + dx * sin + dy * cos))
        }));

        console.log('[CardDetector][AI] AI 角點:', JSON.stringify(corners.map(c => ({x: Math.round(c.x), y: Math.round(c.y)}))));

        // 驗證長寬比
        const w = this._distance(corners[0], corners[1]);
        const h = this._distance(corners[0], corners[3]);
        const aspectRatio = Math.max(w, h) / Math.min(w, h);
        console.log(`[CardDetector][AI] 驗證: ratio=${aspectRatio.toFixed(2)}`);

        if (aspectRatio < 1.1 || aspectRatio > 3.5) {
            console.warn(`[CardDetector][AI] ratio ${aspectRatio.toFixed(2)} 異常`);
            return null;
        }

        // 嘗試用 OpenCV 在 AI 偵測區域內精修角點
        let finalCorners = corners;
        let method = 'ai';
        try {
            const refined = this._refineCorners(cv, src, corners);
            if (refined) {
                console.log('[CardDetector][AI] ✓ OpenCV 精修成功');
                finalCorners = refined;
                method = 'ai+cv-refined';
            } else {
                console.log('[CardDetector][AI] OpenCV 精修無結果，使用 AI 角點');
            }
        } catch (e) {
            console.warn('[CardDetector][AI] OpenCV 精修異常:', e.message);
        }

        // padding = 名片較大邊的 2%
        const cardMaxDim = Math.max(cardLong, cardShort);
        const padding = Math.round(cardMaxDim * 0.02);
        console.log(`[CardDetector][AI] padding=${padding}px, method=${method}`);
        const padded = this._addPadding(finalCorners, imgW, imgH, padding);
        return this._perspectiveTransform(cv, src, padded, method);
    }

    /**
     * 用 OpenCV 在 AI 偵測區域內精修名片角點
     * NOTE: GPT-4o 提供語義級定位（知道什麼是名片），
     *       OpenCV 提供像素級精度（精確的邊緣位置）。
     *       兩者結合 = 最佳裁切效果。
     */
    _refineCorners(cv, src, aiCorners) {
        // 計算 AI 區域的 axis-aligned bounding box + padding
        const refinePadding = 80;
        const xs = aiCorners.map(c => c.x);
        const ys = aiCorners.map(c => c.y);
        const x1 = Math.max(0, Math.floor(Math.min(...xs) - refinePadding));
        const y1 = Math.max(0, Math.floor(Math.min(...ys) - refinePadding));
        const x2 = Math.min(src.cols, Math.ceil(Math.max(...xs) + refinePadding));
        const y2 = Math.min(src.rows, Math.ceil(Math.max(...ys) + refinePadding));
        const roiW = x2 - x1;
        const roiH = y2 - y1;

        if (roiW < 100 || roiH < 100) return null;

        const roi = src.roi(new cv.Rect(x1, y1, roiW, roiH));
        const gray = new cv.Mat();
        const blurred = new cv.Mat();

        cv.cvtColor(roi, gray, cv.COLOR_RGBA2GRAY);
        cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);

        const roiArea = roiW * roiH;
        let bestCorners = null;
        let bestScore = 0;

        // 嘗試多組 Canny 閾值找四邊形
        const thresholdSets = [[50, 150], [30, 100], [75, 200], [20, 80]];

        for (const [low, high] of thresholdSets) {
            const edges = new cv.Mat();
            cv.Canny(blurred, edges, low, high);

            const dilateKernel = cv.Mat.ones(3, 3, cv.CV_8U);
            cv.dilate(edges, edges, dilateKernel, new cv.Point(-1, -1), 2);

            const contours = new cv.MatVector();
            const hierarchy = new cv.Mat();
            cv.findContours(edges, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

            for (let i = 0; i < contours.size(); i++) {
                const contour = contours.get(i);
                const area = cv.contourArea(contour);

                // 名片應佔 ROI 的 25%~98%
                if (area < roiArea * 0.25 || area > roiArea * 0.98) continue;

                const peri = cv.arcLength(contour, true);
                const approx = new cv.Mat();
                cv.approxPolyDP(contour, approx, 0.02 * peri, true);

                if (approx.rows === 4 && cv.isContourConvex(approx)) {
                    // 轉換回原圖座標
                    const corners = [];
                    for (let j = 0; j < 4; j++) {
                        corners.push({
                            x: approx.intAt(j, 0) + x1,
                            y: approx.intAt(j, 1) + y1
                        });
                    }

                    const sorted = this._sortCorners(corners);
                    const w = this._distance(sorted[0], sorted[1]);
                    const h = this._distance(sorted[0], sorted[3]);
                    const ratio = Math.max(w, h) / Math.min(w, h);

                    if (ratio >= 1.2 && ratio <= 2.5) {
                        const ratioScore = 1 - Math.abs(ratio - 1.6) / 0.8;
                        const areaScore = area / roiArea;
                        const score = ratioScore * 0.5 + areaScore * 0.5;

                        if (score > bestScore) {
                            bestScore = score;
                            bestCorners = sorted;
                        }
                    }
                }
                approx.delete();
            }

            edges.delete();
            dilateKernel.delete();
            contours.delete();
            hierarchy.delete();

            if (bestCorners && bestScore > 0.5) break;
        }

        roi.delete();
        gray.delete();
        blurred.delete();

        if (bestCorners) {
            console.log(`[CardDetector][refine] 找到四邊形, score=${bestScore.toFixed(3)}`);
        }
        return bestCorners;
    }

    /**
     * 策略 1：利用名片亮色特性，透過亮度閾值分割偵測
     * NOTE: 名片上可能有大面積深色元素（藍色區塊、照片等），
     *       Otsu 會將這些區域排除。解決方法是找到所有亮色輪廓，
     *       將它們的點合併成一個凸包（convex hull），
     *       這樣即使名片被深色區域分割成多塊，仍能正確偵測整張名片。
     */
    _detectByBrightness(cv, src) {
        const gray = new cv.Mat();
        const blurred = new cv.Mat();
        const binary = new cv.Mat();

        cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
        cv.GaussianBlur(gray, blurred, new cv.Size(7, 7), 0);

        // 用較高閾值確保灰色背景不被誤判為名片
        const otsuThresh = cv.threshold(blurred, binary, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
        const highThresh = Math.max(otsuThresh, 160);
        cv.threshold(blurred, binary, highThresh, 255, cv.THRESH_BINARY);
        console.log(`[CardDetector][brightness] Otsu=${Math.round(otsuThresh)}, 使用閾值=${highThresh}`);

        // 侵蝕去除背景雜點，再膨脹連接名片內部區域
        const morphKernel = cv.Mat.ones(5, 5, cv.CV_8U);
        cv.erode(binary, binary, morphKernel, new cv.Point(-1, -1), 2);
        cv.dilate(binary, binary, morphKernel, new cv.Point(-1, -1), 3);

        // 找最大的單一輪廓
        const contours = new cv.MatVector();
        const hierarchy = new cv.Mat();
        cv.findContours(binary, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

        const imgArea = src.rows * src.cols;
        let bestContour = null;
        let maxArea = 0;
        for (let i = 0; i < contours.size(); i++) {
            const contour = contours.get(i);
            const area = cv.contourArea(contour);
            if (area > maxArea && area > imgArea * 0.05 && area < imgArea * 0.85) {
                maxArea = area;
                bestContour = contour;
            }
        }

        let result = null;
        if (bestContour) {
            const rotatedRect = cv.minAreaRect(bestContour);
            const vertices = cv.RotatedRect.points(rotatedRect);

            console.log(`[CardDetector][brightness] 最大輪廓面積: ${(maxArea / imgArea * 100).toFixed(1)}%`);
            console.log(`[CardDetector][brightness] rotatedRect: angle=${rotatedRect.angle.toFixed(1)}, size=${rotatedRect.size.width.toFixed(0)}x${rotatedRect.size.height.toFixed(0)}`);

            const corners = this._sortCorners(vertices);
            const paddedCorners = this._addPadding(corners, src.cols, src.rows, 15);
            result = this._perspectiveTransform(cv, src, paddedCorners, 'brightness');
        }

        gray.delete();
        blurred.delete();
        binary.delete();
        morphKernel.delete();
        contours.delete();
        hierarchy.delete();

        return result;
    }

    /**
     * 策略 1（主要）：Canny 邊緣偵測找名片四邊形
     * NOTE: 這是最可靠的方法，因為它偵測的是物理邊界線，
     *       不受背景亮度影響（淺色桌面、深色桌面都能處理）。
     * 流程：灰階 → 模糊 → Canny → 膨脹連接 → 找四邊形 → 透視變換
     */
    _detectByEdge(cv, src) {
        const gray = new cv.Mat();
        const blurred = new cv.Mat();

        cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
        cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);

        const imgArea = src.rows * src.cols;

        // 嘗試多組 Canny 閾值，從嚴格到寬鬆
        const thresholds = [
            [50, 150],   // 標準
            [30, 100],   // 較寬鬆
            [75, 200],   // 較嚴格
            [20, 80],    // 最寬鬆
        ];

        let bestResult = null;
        let bestScore = 0;

        for (const [low, high] of thresholds) {
            const edges = new cv.Mat();
            cv.Canny(blurred, edges, low, high);

            // 膨脹連接相鄰邊緣
            const dilateKernel = cv.Mat.ones(3, 3, cv.CV_8U);
            cv.dilate(edges, edges, dilateKernel, new cv.Point(-1, -1), 2);

            // 找輪廓
            const contours = new cv.MatVector();
            const hierarchy = new cv.Mat();
            cv.findContours(edges, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

            // 按面積排序，找最大的符合條件的輪廓
            let candidates = [];
            for (let i = 0; i < contours.size(); i++) {
                const contour = contours.get(i);
                const area = cv.contourArea(contour);
                // 名片面積應在圖片的 5%~85%
                if (area > imgArea * 0.05 && area < imgArea * 0.85) {
                    candidates.push({ contour, area, index: i });
                }
            }
            candidates.sort((a, b) => b.area - a.area);

            for (const { contour, area } of candidates) {
                // 嘗試用 approxPolyDP 找四邊形
                const peri = cv.arcLength(contour, true);
                const approx = new cv.Mat();
                cv.approxPolyDP(contour, approx, 0.02 * peri, true);

                let corners = null;
                let method = 'edge-quad';

                if (approx.rows === 4) {
                    // 找到四邊形！提取四個角點
                    corners = [];
                    for (let j = 0; j < 4; j++) {
                        corners.push({
                            x: approx.intAt(j, 0),
                            y: approx.intAt(j, 1)
                        });
                    }

                    // 檢查凸度：確保是凸四邊形（不是凹的）
                    const isConvex = cv.isContourConvex(approx);
                    if (!isConvex) {
                        approx.delete();
                        continue;
                    }
                } else {
                    // 非四邊形，用 minAreaRect 作為備用
                    const rotatedRect = cv.minAreaRect(contour);
                    const vertices = cv.RotatedRect.points(rotatedRect);
                    corners = vertices.map(v => ({ x: v.x, y: v.y }));
                    method = 'edge-rect';
                }

                approx.delete();

                // 驗證長寬比是否符合名片（通常 1.4~2.0，但考慮旋轉後可能是倒數）
                const sortedCorners = this._sortCorners(corners);
                const w = Math.sqrt(
                    Math.pow(sortedCorners[1].x - sortedCorners[0].x, 2) +
                    Math.pow(sortedCorners[1].y - sortedCorners[0].y, 2)
                );
                const h = Math.sqrt(
                    Math.pow(sortedCorners[3].x - sortedCorners[0].x, 2) +
                    Math.pow(sortedCorners[3].y - sortedCorners[0].y, 2)
                );
                const aspectRatio = Math.max(w, h) / Math.min(w, h);

                // 名片長寬比通常在 1.4 ~ 2.0 之間（標準 90x54mm = 1.67）
                if (aspectRatio < 1.3 || aspectRatio > 2.5) {
                    console.log(`[CardDetector][edge] 長寬比 ${aspectRatio.toFixed(2)} 不符合名片，跳過`);
                    continue;
                }

                // 計算分數：長寬比接近 1.6（標準名片）權重更高
                const ratioScore = 1 - Math.abs(aspectRatio - 1.6) / 0.8;
                const areaScore = area / imgArea;
                const score = areaScore * 0.4 + ratioScore * 0.6;

                console.log(`[CardDetector][${method}] 候選: area=${(area / imgArea * 100).toFixed(1)}%, ratio=${aspectRatio.toFixed(2)}, score=${score.toFixed(3)}, canny=[${low},${high}]`);

                if (score > bestScore) {
                    bestScore = score;
                    const paddedCorners = this._addPadding(sortedCorners, src.cols, src.rows, 15);
                    const result = this._perspectiveTransform(cv, src, paddedCorners, method);
                    if (result) {
                        bestResult = result;
                    }
                }

                // 如果找到一個好的四邊形，不需要繼續嘗試其他閾值
                if (bestResult && method === 'edge-quad' && score > 0.1) {
                    edges.delete();
                    dilateKernel.delete();
                    contours.delete();
                    hierarchy.delete();
                    gray.delete();
                    blurred.delete();
                    return bestResult;
                }
            }

            edges.delete();
            dilateKernel.delete();
            contours.delete();
            hierarchy.delete();
        }

        gray.delete();
        blurred.delete();

        if (bestResult) {
            console.log('[CardDetector][edge] 最佳結果 score:', bestScore.toFixed(3));
        }
        return bestResult;
    }

    /**
     * 策略 3：找最大輪廓的 bounding rect（簡單穩健的備用方案）
     */
    _detectByBoundingRect(cv, src) {
        const gray = new cv.Mat();
        const blurred = new cv.Mat();
        const binary = new cv.Mat();

        cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
        cv.GaussianBlur(gray, blurred, new cv.Size(7, 7), 0);
        cv.threshold(blurred, binary, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);

        const kernel = cv.Mat.ones(7, 7, cv.CV_8U);
        cv.morphologyEx(binary, binary, cv.MORPH_CLOSE, kernel);

        const contours = new cv.MatVector();
        const hierarchy = new cv.Mat();
        cv.findContours(binary, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

        const imgArea = src.rows * src.cols;
        let bestContour = null;
        let maxArea = 0;

        for (let i = 0; i < contours.size(); i++) {
            const area = cv.contourArea(contours.get(i));
            if (area > maxArea && area > imgArea * 0.05 && area < imgArea * 0.95) {
                maxArea = area;
                bestContour = contours.get(i);
            }
        }

        let result = null;
        if (bestContour) {
            // 使用 minAreaRect（支援旋轉）而非 boundingRect（僅水平）
            const rotatedRect = cv.minAreaRect(bestContour);
            const vertices = cv.RotatedRect.points(rotatedRect);
            const corners = this._sortCorners(vertices);
            const paddedCorners = this._addPadding(corners, src.cols, src.rows, 15);

            console.log(`[CardDetector][bounding-rect] 改用 minAreaRect, angle=${rotatedRect.angle.toFixed(1)}`);
            result = this._perspectiveTransform(cv, src, paddedCorners, 'bounding-rotated');
        }

        gray.delete();
        blurred.delete();
        binary.delete();
        kernel.delete();
        contours.delete();
        hierarchy.delete();

        return result;
    }

    /**
     * 從二值化影像中找到名片輪廓，使用 minAreaRect 裁切
     * NOTE: minAreaRect 比 approxPolyDP 更穩健，不要求完美的四邊形輪廓
     */
    _findCardFromBinary(cv, binaryImage, src, strategyName) {
        const contours = new cv.MatVector();
        const hierarchy = new cv.Mat();
        cv.findContours(binaryImage, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

        const imgArea = src.rows * src.cols;
        let bestContour = null;
        let maxArea = 0;

        for (let i = 0; i < contours.size(); i++) {
            const contour = contours.get(i);
            const area = cv.contourArea(contour);

            // 名片應佔圖片面積的 5%~90%
            if (area > maxArea && area > imgArea * 0.05 && area < imgArea * 0.90) {
                maxArea = area;
                bestContour = contour;
            }
        }

        let result = null;

        if (bestContour) {
            // 使用 minAreaRect 取得最小旋轉外接矩形
            const rotatedRect = cv.minAreaRect(bestContour);
            const vertices = cv.RotatedRect.points(rotatedRect);

            console.log(`[CardDetector][${strategyName}] 偵測到名片，面積比: ${(maxArea / imgArea * 100).toFixed(1)}%`);
            console.log(`[CardDetector][${strategyName}] rotatedRect: angle=${rotatedRect.angle.toFixed(1)}, size=${rotatedRect.size.width.toFixed(0)}x${rotatedRect.size.height.toFixed(0)}`);

            // 排序角點並加 padding 後執行透視變換
            // NOTE: padding = 20px 確保名片完整保留，寧可多留一點邊也不要切到名片
            const corners = this._sortCorners(vertices);
            const paddedCorners = this._addPadding(corners, src.cols, src.rows, 20);

            result = this._perspectiveTransform(cv, src, paddedCorners, strategyName);
        } else {
            console.log(`[CardDetector][${strategyName}] 未找到合適的輪廓`);
        }

        contours.delete();
        hierarchy.delete();

        return result;
    }

    /**
     * 對角點加 padding，確保名片邊緣不被裁切
     * NOTE: 向外擴展每個角點，避免名片內容被切掉
     */
    _addPadding(corners, imgWidth, imgHeight, padding) {
        // 計算中心點
        const cx = corners.reduce((s, c) => s + c.x, 0) / 4;
        const cy = corners.reduce((s, c) => s + c.y, 0) / 4;

        return corners.map(c => {
            // 從中心向外擴展
            const dx = c.x - cx;
            const dy = c.y - cy;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const scale = (dist + padding) / dist;

            return {
                x: Math.max(0, Math.min(imgWidth - 1, Math.round(cx + dx * scale))),
                y: Math.max(0, Math.min(imgHeight - 1, Math.round(cy + dy * scale)))
            };
        });
    }

    /**
     * 排序四個角點：左上、右上、右下、左下
     */
    _sortCorners(vertices) {
        const corners = vertices.map(v => ({ x: v.x, y: v.y }));

        // 依 y 座標分為上下兩組
        corners.sort((a, b) => a.y - b.y);
        const top = corners.slice(0, 2).sort((a, b) => a.x - b.x);
        const bottom = corners.slice(2, 4).sort((a, b) => a.x - b.x);

        return [top[0], top[1], bottom[1], bottom[0]]; // 左上、右上、右下、左下
    }

    /**
     * 執行透視變換
     */
    _perspectiveTransform(cv, src, corners, methodName) {
        // 計算目標尺寸（根據偵測到的角點距離）
        const widthTop = this._distance(corners[0], corners[1]);
        const widthBottom = this._distance(corners[3], corners[2]);
        const heightLeft = this._distance(corners[0], corners[3]);
        const heightRight = this._distance(corners[1], corners[2]);

        const targetWidth = Math.round(Math.max(widthTop, widthBottom));
        const targetHeight = Math.round(Math.max(heightLeft, heightRight));

        // 限制尺寸在合理範圍內，同時保持長寬比
        let finalWidth = Math.max(targetWidth, 200);
        let finalHeight = Math.max(targetHeight, 100);
        const maxDim = 2000;
        if (finalWidth > maxDim || finalHeight > maxDim) {
            const scale = maxDim / Math.max(finalWidth, finalHeight);
            finalWidth = Math.round(finalWidth * scale);
            finalHeight = Math.round(finalHeight * scale);
        }

        const srcPoints = cv.matFromArray(4, 1, cv.CV_32FC2, [
            corners[0].x, corners[0].y,
            corners[1].x, corners[1].y,
            corners[2].x, corners[2].y,
            corners[3].x, corners[3].y
        ]);

        const dstPoints = cv.matFromArray(4, 1, cv.CV_32FC2, [
            0, 0,
            finalWidth, 0,
            finalWidth, finalHeight,
            0, finalHeight
        ]);

        const transformMatrix = cv.getPerspectiveTransform(srcPoints, dstPoints);
        const dst = new cv.Mat();
        const dsize = new cv.Size(finalWidth, finalHeight);
        cv.warpPerspective(src, dst, transformMatrix, dsize);

        const resultCanvas = document.createElement('canvas');
        resultCanvas.width = finalWidth;
        resultCanvas.height = finalHeight;
        cv.imshow(resultCanvas, dst);

        srcPoints.delete();
        dstPoints.delete();
        transformMatrix.delete();
        dst.delete();

        console.log(`[CardDetector] 透視變換完成: ${finalWidth}x${finalHeight}, method=${methodName}`);

        return {
            canvas: resultCanvas,
            dataURL: resultCanvas.toDataURL('image/jpeg', 0.92),
            width: finalWidth,
            height: finalHeight,
            corners: corners,
            method: methodName
        };
    }

    /**
     * Canvas 備用裁切（OpenCV 不可用時）
     * 使用像素亮度分析找出名片區域
     */
    canvasFallbackCrop(sourceCanvas) {
        const width = sourceCanvas.width;
        const height = sourceCanvas.height;
        const ctx = sourceCanvas.getContext('2d');
        const imageData = ctx.getImageData(0, 0, width, height);
        const data = imageData.data;

        // 計算每行每列的平均亮度
        const rowBrightness = new Float32Array(height);
        const colBrightness = new Float32Array(width);

        for (let y = 0; y < height; y++) {
            let sum = 0;
            for (let x = 0; x < width; x++) {
                const idx = (y * width + x) * 4;
                sum += data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;
            }
            rowBrightness[y] = sum / width;
        }

        for (let x = 0; x < width; x++) {
            let sum = 0;
            for (let y = 0; y < height; y++) {
                const idx = (y * width + x) * 4;
                sum += data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;
            }
            colBrightness[x] = sum / height;
        }

        // 使用亮度跳變來偵測名片邊界
        const avgBrightness = rowBrightness.reduce((a, b) => a + b) / height;
        const threshold = avgBrightness * 0.9;

        let top = 0, bottom = height - 1, left = 0, right = width - 1;

        for (let y = 0; y < height; y++) {
            if (rowBrightness[y] > threshold) { top = y; break; }
        }
        for (let y = height - 1; y >= 0; y--) {
            if (rowBrightness[y] > threshold) { bottom = y; break; }
        }
        for (let x = 0; x < width; x++) {
            if (colBrightness[x] > threshold) { left = x; break; }
        }
        for (let x = width - 1; x >= 0; x--) {
            if (colBrightness[x] > threshold) { right = x; break; }
        }

        const pad = 5;
        top = Math.max(0, top - pad);
        bottom = Math.min(height - 1, bottom + pad);
        left = Math.max(0, left - pad);
        right = Math.min(width - 1, right + pad);

        const cropW = right - left + 1;
        const cropH = bottom - top + 1;

        if (cropW < width * 0.2 || cropH < height * 0.2) {
            return this._simpleRatioCrop(sourceCanvas);
        }

        const resultCanvas = document.createElement('canvas');
        resultCanvas.width = cropW;
        resultCanvas.height = cropH;
        const rctx = resultCanvas.getContext('2d');
        rctx.drawImage(sourceCanvas, left, top, cropW, cropH, 0, 0, cropW, cropH);

        return {
            canvas: resultCanvas,
            dataURL: resultCanvas.toDataURL('image/jpeg', 0.92),
            width: cropW,
            height: cropH,
            method: 'brightness-fallback'
        };
    }

    /**
     * 最簡單的比例裁切（最終備用）
     */
    _simpleRatioCrop(sourceCanvas) {
        const w = sourceCanvas.width;
        const h = sourceCanvas.height;
        const cropRatio = 0.12;
        const rx = Math.round(w * cropRatio);
        const ry = Math.round(h * cropRatio);
        const rw = Math.round(w * (1 - cropRatio * 2));
        const rh = Math.round(h * (1 - cropRatio * 2));

        const resultCanvas = document.createElement('canvas');
        resultCanvas.width = rw;
        resultCanvas.height = rh;
        const ctx = resultCanvas.getContext('2d');
        ctx.drawImage(sourceCanvas, rx, ry, rw, rh, 0, 0, rw, rh);

        return {
            canvas: resultCanvas,
            dataURL: resultCanvas.toDataURL('image/jpeg', 0.92),
            width: rw,
            height: rh,
            method: 'ratio-crop'
        };
    }

    /**
     * 計算兩點距離
     */
    _distance(p1, p2) {
        return Math.sqrt(Math.pow(p2.x - p1.x, 2) + Math.pow(p2.y - p1.y, 2));
    }

    /**
     * 增強圖片品質
     */
    enhanceImage(canvas) {
        if (!this.isReady) return canvas;

        try {
            const cv = this.cv;
            const src = cv.imread(canvas);
            const dst = new cv.Mat();
            const lab = new cv.Mat();

            cv.cvtColor(src, lab, cv.COLOR_RGBA2RGB);
            cv.cvtColor(lab, lab, cv.COLOR_RGB2Lab);

            const labChannels = new cv.MatVector();
            cv.split(lab, labChannels);

            const clahe = new cv.CLAHE(2.0, new cv.Size(8, 8));
            clahe.apply(labChannels.get(0), labChannels.get(0));

            cv.merge(labChannels, lab);
            cv.cvtColor(lab, dst, cv.COLOR_Lab2RGB);
            cv.cvtColor(dst, dst, cv.COLOR_RGB2RGBA);

            const resultCanvas = document.createElement('canvas');
            resultCanvas.width = canvas.width;
            resultCanvas.height = canvas.height;
            cv.imshow(resultCanvas, dst);

            src.delete();
            dst.delete();
            lab.delete();
            labChannels.delete();

            return resultCanvas;
        } catch (error) {
            console.error('圖片增強失敗:', error);
            return canvas;
        }
    }
}

export default CardDetector;

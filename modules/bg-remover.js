/**
 * 名片裁切模組 - Card Cropper
 *
 * 策略（依優先順序）：
 * 1. Canny 邊緣偵測 → 找最大凸四邊形 → 透視校正
 * 2. Flood fill 遮罩 → 侵蝕 → 凸包 → approxPolyDP 找四角 → 透視校正
 * 3. Flood fill 遮罩 → minAreaRect → 透視校正
 * 4. 軸對齊裁切（fallback）
 */

class BgRemover {
    static VERSION = '20260301g';

    constructor() {
        console.log('%c[BgRemover] 版本: ' + BgRemover.VERSION, 'color: orange; font-size: 14px; font-weight: bold');
    }

    async processImage(sourceCanvas, onProgress) {
        const W = sourceCanvas.width, H = sourceCanvas.height;
        console.log(`[BgRemover] 開始處理 ${W}x${H}`);

        const cvReady = typeof cv !== 'undefined' && cv.Mat;
        if (!cvReady) {
            console.warn('[BgRemover] OpenCV 不可用');
            return this._noop(sourceCanvas);
        }

        // 縮小圖
        const { smallCanvas, sw, sh, scale } = this._downscale(sourceCanvas);

        // === 策略 1：Canny 邊緣偵測 ===
        if (onProgress) onProgress('邊緣偵測中...', 15);
        try {
            const r = this._cannyQuad(smallCanvas, sw, sh, scale, sourceCanvas);
            if (r) { if (onProgress) onProgress('完成！', 100); return r; }
        } catch (e) { console.warn('[BgRemover][canny] 失敗:', e.message); }

        // === 策略 2+3：Flood fill 遮罩 ===
        if (onProgress) onProgress('分析背景中...', 30);
        try {
            const r = this._floodFillPipeline(smallCanvas, sw, sh, scale, sourceCanvas, onProgress);
            if (r) { if (onProgress) onProgress('完成！', 100); return r; }
        } catch (e) { console.warn('[BgRemover][flood] 失敗:', e.message); }

        if (onProgress) onProgress('完成', 100);
        return this._noop(sourceCanvas);
    }

    // =====================================================================
    // 共用：縮小圖
    // =====================================================================
    _downscale(sourceCanvas) {
        const W = sourceCanvas.width, H = sourceCanvas.height;
        const MAX = 800;
        let scale = 1;
        if (Math.max(W, H) > MAX) scale = MAX / Math.max(W, H);
        const sw = Math.round(W * scale), sh = Math.round(H * scale);

        const c = document.createElement('canvas');
        c.width = sw; c.height = sh;
        c.getContext('2d').drawImage(sourceCanvas, 0, 0, sw, sh);
        console.log(`[BgRemover] 縮放: ${W}x${H} → ${sw}x${sh} (scale=${scale.toFixed(3)})`);
        return { smallCanvas: c, sw, sh, scale };
    }

    // =====================================================================
    // 策略 1：Canny 邊緣偵測 → 找最大凸四邊形
    // =====================================================================
    _cannyQuad(smallCanvas, sw, sh, scale, sourceCanvas) {
        const src = cv.imread(smallCanvas);
        const gray = new cv.Mat();
        cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
        src.delete();

        // 強模糊抑制布料紋理
        const blurred = new cv.Mat();
        cv.GaussianBlur(gray, blurred, new cv.Size(11, 11), 0);
        gray.delete();

        let bestQuad = null;
        let bestArea = 0;

        for (const [lo, hi] of [[20, 60], [40, 120], [75, 200]]) {
            const edges = new cv.Mat();
            cv.Canny(blurred, edges, lo, hi);

            const dk = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3));
            cv.dilate(edges, edges, dk, new cv.Point(-1, -1), 2);
            dk.delete();

            const contours = new cv.MatVector();
            const hier = new cv.Mat();
            cv.findContours(edges, contours, hier, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
            edges.delete();

            for (let i = 0; i < contours.size(); i++) {
                const area = cv.contourArea(contours.get(i));
                if (area / (sw * sh) < 0.15 || area / (sw * sh) > 0.92) continue;
                if (area <= bestArea) continue;

                const peri = cv.arcLength(contours.get(i), true);
                for (const eps of [0.02, 0.03, 0.04, 0.05]) {
                    const approx = new cv.Mat();
                    cv.approxPolyDP(contours.get(i), approx, eps * peri, true);
                    if (approx.rows === 4 && cv.isContourConvex(approx)) {
                        const pts = this._matToPoints(approx, scale);
                        bestQuad = pts;
                        bestArea = area;
                    }
                    approx.delete();
                }
            }
            contours.delete(); hier.delete();
        }
        blurred.delete();

        if (bestQuad) {
            console.log(`[BgRemover][canny] ✓ 四邊形 area=${(bestArea / sw / sh * 100).toFixed(1)}%`);
            return this._perspTransform(bestQuad, sourceCanvas, 'canny-quad');
        }
        console.log('[BgRemover][canny] 未找到四邊形');
        return null;
    }

    // =====================================================================
    // 策略 2+3：Flood fill → 侵蝕 → 凸包 → 找四角 or minAreaRect
    // =====================================================================
    _floodFillPipeline(smallCanvas, sw, sh, scale, sourceCanvas, onProgress) {
        const data = smallCanvas.getContext('2d').getImageData(0, 0, sw, sh).data;
        const N = sw * sh;

        // --- 背景色（邊緣中位數）---
        const edge = [];
        for (let x = 0; x < sw; x += 2) {
            edge.push([data[x * 4], data[x * 4 + 1], data[x * 4 + 2]]);
            const j = ((sh - 1) * sw + x) * 4;
            edge.push([data[j], data[j + 1], data[j + 2]]);
        }
        for (let y = 1; y < sh - 1; y += 2) {
            const j1 = y * sw * 4;
            edge.push([data[j1], data[j1 + 1], data[j1 + 2]]);
            const j2 = (y * sw + sw - 1) * 4;
            edge.push([data[j2], data[j2 + 1], data[j2 + 2]]);
        }
        edge.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
        const m = Math.floor(edge.length / 2);
        const bgR = edge[m][0], bgG = edge[m][1], bgB = edge[m][2];
        console.log(`[BgRemover] 背景色: rgb(${bgR},${bgG},${bgB})`);

        // --- BFS flood fill ---
        const visited = new Uint8Array(N);
        const isBg = new Uint8Array(N);
        const tol = 65 * 3;
        const queue = new Int32Array(N);
        let qH = 0, qT = 0;
        const enq = p => { if (p >= 0 && p < N && !visited[p]) { visited[p] = 1; queue[qT++] = p; } };

        for (let x = 0; x < sw; x++) { enq(x); enq((sh - 1) * sw + x); }
        for (let y = 1; y < sh - 1; y++) { enq(y * sw); enq(y * sw + sw - 1); }

        while (qH < qT) {
            const p = queue[qH++], idx = p * 4;
            const d2 = Math.abs(data[idx] - bgR) + Math.abs(data[idx + 1] - bgG) + Math.abs(data[idx + 2] - bgB);
            if (d2 < tol) {
                isBg[p] = 1;
                const x = p % sw, y = (p - x) / sw;
                if (x > 0) enq(p - 1);
                if (x < sw - 1) enq(p + 1);
                if (y > 0) enq(p - sw);
                if (y < sh - 1) enq(p + sw);
            }
        }

        let bgCnt = 0;
        for (let i = 0; i < N; i++) if (isBg[i]) bgCnt++;
        const bgPct = (bgCnt / N * 100).toFixed(1);
        console.log(`[BgRemover] 背景: ${bgPct}%, 前景: ${(100 - bgPct).toFixed(1)}%`);

        if (onProgress) onProgress('輪廓偵測中...', 50);

        // --- 遮罩 → canvas → cv.imread ---
        const maskCanvas = document.createElement('canvas');
        maskCanvas.width = sw; maskCanvas.height = sh;
        const mctx = maskCanvas.getContext('2d');
        const mImg = mctx.createImageData(sw, sh);
        const md = mImg.data;
        for (let i = 0; i < N; i++) {
            const v = isBg[i] ? 0 : 255;
            md[i * 4] = v; md[i * 4 + 1] = v; md[i * 4 + 2] = v; md[i * 4 + 3] = 255;
        }
        mctx.putImageData(mImg, 0, 0);

        const mask4 = cv.imread(maskCanvas);
        const mask = new cv.Mat();
        cv.cvtColor(mask4, mask, cv.COLOR_RGBA2GRAY);
        mask4.delete();
        cv.threshold(mask, mask, 127, 255, cv.THRESH_BINARY);

        // --- 形態學清理 ---
        // 閉合填洞
        const k1 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(9, 9));
        cv.morphologyEx(mask, mask, cv.MORPH_CLOSE, k1);
        k1.delete();
        // 開運算去小雜點
        const k2 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(7, 7));
        cv.morphologyEx(mask, mask, cv.MORPH_OPEN, k2);
        k2.delete();
        // ★ 侵蝕：將邊界向內收縮，去除邊緣過渡區域的雜訊
        const k3 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
        cv.erode(mask, mask, k3, new cv.Point(-1, -1), 2); // 2次侵蝕
        k3.delete();

        // --- 找輪廓 ---
        const contours = new cv.MatVector();
        const hier = new cv.Mat();
        cv.findContours(mask, contours, hier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
        mask.delete();

        let maxA = 0, maxI = -1;
        for (let i = 0; i < contours.size(); i++) {
            const a = cv.contourArea(contours.get(i));
            if (a > maxA) { maxA = a; maxI = i; }
        }

        if (maxI < 0 || maxA / N < 0.05) {
            console.warn(`[BgRemover] 輪廓過小: ${(maxA / N * 100).toFixed(1)}%`);
            contours.delete(); hier.delete();
            return this._axisAlignedCrop(isBg, sw, sh, scale, N, sourceCanvas);
        }

        console.log(`[BgRemover] 最大輪廓: ${(maxA / N * 100).toFixed(1)}%, 輪廓數: ${contours.size()}`);

        // --- 凸包 ---
        const hull = new cv.Mat();
        cv.convexHull(contours.get(maxI), hull);

        // --- 嘗試 approxPolyDP 找四角 ---
        const peri = cv.arcLength(hull, true);
        let quadPts = null;

        for (const eps of [0.015, 0.02, 0.025, 0.03, 0.04, 0.05, 0.06, 0.08]) {
            const approx = new cv.Mat();
            cv.approxPolyDP(hull, approx, eps * peri, true);
            if (approx.rows === 4 && cv.isContourConvex(approx)) {
                quadPts = this._matToPoints(approx, scale);
                console.log(`[BgRemover] ✓ approxPolyDP 四邊形 (eps=${eps})`);
                approx.delete();
                break;
            }
            approx.delete();
        }

        if (!quadPts) {
            // Fallback: minAreaRect on hull
            console.log('[BgRemover] approxPolyDP 未找到四邊形，用 minAreaRect');
            const rr = cv.minAreaRect(hull);
            const verts = cv.RotatedRect.points(rr);
            quadPts = verts.map(v => ({ x: v.x / scale, y: v.y / scale }));
            console.log(`[BgRemover] minAreaRect: ${rr.size.width.toFixed(0)}x${rr.size.height.toFixed(0)} angle=${rr.angle.toFixed(1)}°`);
        }

        hull.delete(); contours.delete(); hier.delete();

        if (onProgress) onProgress('透視校正中...', 75);
        return this._perspTransform(quadPts, sourceCanvas, 'flood-persp');
    }

    // =====================================================================
    // 透視變換
    // =====================================================================
    _perspTransform(points, sourceCanvas, method) {
        const W = sourceCanvas.width, H = sourceCanvas.height;
        const sorted = this._sortCorners(points);

        // 根據實際邊長計算輸出尺寸
        const topW = this._dist(sorted[0], sorted[1]);
        const botW = this._dist(sorted[3], sorted[2]);
        const leftH = this._dist(sorted[0], sorted[3]);
        const rightH = this._dist(sorted[1], sorted[2]);

        const outW = Math.round(Math.max(topW, botW));
        const outH = Math.round(Math.max(leftH, rightH));

        if (outW < 100 || outH < 100 || outW > W * 1.2 || outH > H * 1.2) {
            console.warn(`[BgRemover] 透視尺寸異常: ${outW}x${outH}，放棄`);
            return null;
        }

        console.log(`[BgRemover] ✓ ${method}: ${outW}x${outH}`);
        console.log(`[BgRemover]   TL(${sorted[0].x.toFixed(0)},${sorted[0].y.toFixed(0)}) TR(${sorted[1].x.toFixed(0)},${sorted[1].y.toFixed(0)}) BR(${sorted[2].x.toFixed(0)},${sorted[2].y.toFixed(0)}) BL(${sorted[3].x.toFixed(0)},${sorted[3].y.toFixed(0)})`);

        const srcP = cv.matFromArray(4, 1, cv.CV_32FC2, [
            sorted[0].x, sorted[0].y, sorted[1].x, sorted[1].y,
            sorted[2].x, sorted[2].y, sorted[3].x, sorted[3].y
        ]);
        const dstP = cv.matFromArray(4, 1, cv.CV_32FC2, [
            0, 0, outW, 0, outW, outH, 0, outH
        ]);
        const M = cv.getPerspectiveTransform(srcP, dstP);

        const tmpC = document.createElement('canvas');
        tmpC.width = W; tmpC.height = H;
        tmpC.getContext('2d').drawImage(sourceCanvas, 0, 0);

        const srcImg = cv.imread(tmpC);
        const dstImg = new cv.Mat();
        cv.warpPerspective(srcImg, dstImg, M, new cv.Size(outW, outH),
            cv.INTER_LINEAR, cv.BORDER_REPLICATE);

        const result = document.createElement('canvas');
        result.width = outW; result.height = outH;
        cv.imshow(result, dstImg);

        srcP.delete(); dstP.delete(); M.delete();
        srcImg.delete(); dstImg.delete();

        return {
            canvas: result,
            dataURL: result.toDataURL('image/jpeg', 0.92),
            width: outW, height: outH,
            method
        };
    }

    // =====================================================================
    // 工具
    // =====================================================================
    _matToPoints(mat, scale) {
        const pts = [];
        for (let i = 0; i < mat.rows; i++) {
            pts.push({
                x: mat.data32S[i * 2] / scale,
                y: mat.data32S[i * 2 + 1] / scale
            });
        }
        return pts;
    }

    _sortCorners(pts) {
        const s = [...pts].sort((a, b) => a.y - b.y);
        const top = s.slice(0, 2).sort((a, b) => a.x - b.x);
        const bot = s.slice(2, 4).sort((a, b) => a.x - b.x);
        return [top[0], top[1], bot[1], bot[0]]; // TL, TR, BR, BL
    }

    _dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

    _noop(c) {
        return { canvas: c, dataURL: c.toDataURL('image/jpeg', 0.92), width: c.width, height: c.height, method: 'no-crop' };
    }

    // =====================================================================
    // Fallback：軸對齊裁切
    // =====================================================================
    _axisAlignedCrop(isBg, sw, sh, scale, N, sourceCanvas) {
        const W = sourceCanvas.width, H = sourceCanvas.height;
        const TH = 0.15;
        let top = 0, bot = sh - 1, left = 0, right = sw - 1;

        for (let y = 0; y < sh; y++) {
            let fg = 0;
            for (let x = 0; x < sw; x++) if (!isBg[y * sw + x]) fg++;
            if (fg > sw * TH) { top = y; break; }
        }
        for (let y = sh - 1; y >= 0; y--) {
            let fg = 0;
            for (let x = 0; x < sw; x++) if (!isBg[y * sw + x]) fg++;
            if (fg > sw * TH) { bot = y; break; }
        }
        for (let x = 0; x < sw; x++) {
            let fg = 0;
            for (let y = 0; y < sh; y++) if (!isBg[y * sw + x]) fg++;
            if (fg > sh * TH) { left = x; break; }
        }
        for (let x = sw - 1; x >= 0; x--) {
            let fg = 0;
            for (let y = 0; y < sh; y++) if (!isBg[y * sw + x]) fg++;
            if (fg > sh * TH) { right = x; break; }
        }

        const bW = right - left + 1, bH = bot - top + 1;
        if (bW * bH / N > 0.92 || bW * bH / N < 0.05) return this._noop(sourceCanvas);

        const pad = Math.round(10 / scale);
        const oL = Math.max(0, Math.round(left / scale) - pad);
        const oT = Math.max(0, Math.round(top / scale) - pad);
        const oR = Math.min(W - 1, Math.round(right / scale) + pad);
        const oB = Math.min(H - 1, Math.round(bot / scale) + pad);
        const cW = oR - oL + 1, cH = oB - oT + 1;

        const r = document.createElement('canvas');
        r.width = cW; r.height = cH;
        r.getContext('2d').drawImage(sourceCanvas, oL, oT, cW, cH, 0, 0, cW, cH);
        console.log(`[BgRemover][axis] ${cW}x${cH}`);
        return { canvas: r, dataURL: r.toDataURL('image/jpeg', 0.92), width: cW, height: cH, method: 'axis-crop' };
    }
}

export default BgRemover;

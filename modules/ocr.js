/**
 * OCR 文字辨識模組 - 使用 OpenAI GPT-4 Vision API
 * 優先使用 OpenAI Vision，備用 Tesseract.js 離線辨識
 */

class OCRProcessor {
    constructor() {
        this.isReady = false;
        this.useOpenAI = true; // 優先使用 OpenAI Vision
        this.worker = null; // Tesseract 備用
        this.apiKey = null;
    }

    /**
     * 初始化 OCR
     */
    async init(progressCallback = null) {
        if (progressCallback) {
            progressCallback(0.3, '初始化 OCR...');
        }

        // 從 localStorage 讀取 API Key
        this.apiKey = localStorage.getItem('openai_api_key');

        if (this.apiKey) {
            this.useOpenAI = true;
            console.log('將使用 OpenAI GPT-4 Vision API');
        } else {
            console.log('未設定 OpenAI API Key，將使用 Tesseract.js 離線辨識');
            this.useOpenAI = false;
        }

        if (progressCallback) {
            progressCallback(0.7, '載入辨識引擎...');
        }

        this.isReady = true;

        if (progressCallback) {
            progressCallback(1, '初始化完成');
        }
        return true;
    }

    /**
     * 取得目前 OCR 狀態
     */
    getStatus() {
        this.apiKey = localStorage.getItem('openai_api_key');
        if (this.apiKey) {
            return {
                engine: 'OpenAI GPT-4 Vision',
                status: 'ready',
                icon: '✅',
                message: 'OpenAI Vision 已設定，將使用 AI 辨識'
            };
        } else {
            return {
                engine: 'Tesseract.js',
                status: 'fallback',
                icon: '⚠️',
                message: '未設定 API Key，將使用離線辨識（準確度較低）'
            };
        }
    }

    /**
     * 測試 API Key 是否有效
     */
    async testApiKey(apiKey) {
        try {
            const response = await fetch('https://api.openai.com/v1/models', {
                method: 'GET',
                headers: {
                    'Authorization': `Bearer ${apiKey}`
                }
            });

            if (response.ok) {
                return { success: true, message: 'API Key 有效！' };
            } else if (response.status === 401) {
                return { success: false, message: 'API Key 無效，請檢查是否正確' };
            } else {
                const error = await response.json();
                return { success: false, message: error.error?.message || '連線失敗' };
            }
        } catch (error) {
            return { success: false, message: `連線錯誤: ${error.message}` };
        }
    }

    /**
     * 儲存 API Key
     */
    saveApiKey(apiKey) {
        if (apiKey && apiKey.trim()) {
            localStorage.setItem('openai_api_key', apiKey.trim());
            this.apiKey = apiKey.trim();
            this.useOpenAI = true;
            return true;
        }
        return false;
    }

    /**
     * 清除 API Key
     */
    clearApiKey() {
        localStorage.removeItem('openai_api_key');
        this.apiKey = null;
        this.useOpenAI = false;
    }

    /**
     * 辨識圖片中的文字
     * @param {HTMLCanvasElement|string} image - Canvas 元素或圖片 DataURL
     * @returns {Promise<Object>} 辨識結果
     */
    async recognize(image) {
        try {
            console.log('開始 OCR 辨識...');

            // 重新檢查 API Key
            this.apiKey = localStorage.getItem('openai_api_key');
            this.useOpenAI = !!this.apiKey;

            // 取得圖片的 base64 資料
            let base64Image;
            if (image instanceof HTMLCanvasElement) {
                base64Image = image.toDataURL('image/jpeg', 0.9);
            } else if (typeof image === 'string') {
                base64Image = image;
            } else {
                throw new Error('不支援的圖片格式');
            }

            let result;

            // 優先使用 OpenAI Vision API
            if (this.useOpenAI) {
                try {
                    console.log('使用 OpenAI GPT-4 Vision...');
                    result = await this.recognizeWithOpenAI(base64Image);
                } catch (error) {
                    console.warn('OpenAI Vision API 失敗，切換到 Tesseract:', error);
                    result = await this.recognizeWithTesseract(image);
                }
            } else {
                console.log('使用 Tesseract.js 離線辨識...');
                result = await this.recognizeWithTesseract(image);
            }

            console.log('OCR 結果:', result);
            return result;

        } catch (error) {
            console.error('OCR 辨識失敗:', error);
            throw error;
        }
    }

    /**
     * 使用 OpenAI GPT-4 Vision API 辨識
     */
    async recognizeWithOpenAI(base64Image) {
        if (!this.apiKey) {
            throw new Error('未設定 OpenAI API Key');
        }

        const prompt = `你是一個專業的名片辨識系統。請分析這張名片圖片，提取以下資訊並以 JSON 格式回傳：

1. name: 姓名（中文或英文）
2. title: 職稱
3. company: 公司名稱
4. phone: 電話號碼（優先手機，格式化為 xxxx-xxx-xxx）
5. email: 電子郵件

注意事項：
- 如果資訊不存在或無法辨識，請使用空字串 ""
- 電話號碼請去除空格，格式化為標準格式
- 若有多個電話，優先選擇手機號碼
- 公司名稱請保留完整（包含「股份有限公司」等）
- 請直接輸出 JSON，不要加 markdown 標記

請只回傳 JSON 格式，範例：
{"name": "王小明", "title": "技術總監", "company": "科技股份有限公司", "phone": "0912-345-678", "email": "wang@example.com"}`;

        const response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${this.apiKey}`
            },
            body: JSON.stringify({
                model: 'gpt-4o',
                messages: [
                    {
                        role: 'user',
                        content: [
                            {
                                type: 'text',
                                text: prompt
                            },
                            {
                                type: 'image_url',
                                image_url: {
                                    url: base64Image,
                                    detail: 'high'
                                }
                            }
                        ]
                    }
                ],
                max_tokens: 500,
                temperature: 0.1
            })
        });

        if (!response.ok) {
            const error = await response.json();
            throw new Error(`OpenAI API 錯誤: ${error.error?.message || response.statusText}`);
        }

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content || '';

        console.log('OpenAI 回應:', content);

        // 解析 JSON 結果
        try {
            // 移除可能的 markdown 標記
            let jsonStr = content.trim();
            if (jsonStr.startsWith('```json')) {
                jsonStr = jsonStr.slice(7);
            }
            if (jsonStr.startsWith('```')) {
                jsonStr = jsonStr.slice(3);
            }
            if (jsonStr.endsWith('```')) {
                jsonStr = jsonStr.slice(0, -3);
            }
            jsonStr = jsonStr.trim();

            const parsed = JSON.parse(jsonStr);

            return {
                raw: content,
                parsed: {
                    name: parsed.name || '',
                    title: parsed.title || '',
                    company: parsed.company || '',
                    phone: parsed.phone || '',
                    email: parsed.email || ''
                },
                confidence: 95,
                engine: 'OpenAI GPT-4 Vision'
            };
        } catch (parseError) {
            console.warn('JSON 解析失敗，嘗試手動解析:', parseError);
            // 如果 JSON 解析失敗，回傳原始文字讓後續處理
            return {
                raw: content,
                parsed: this.parseCardInfo(content),
                confidence: 80,
                engine: 'OpenAI GPT-4 Vision (手動解析)'
            };
        }
    }

    /**
     * 使用 Tesseract.js 辨識（備用）
     */
    async recognizeWithTesseract(image) {
        console.log('使用 Tesseract.js 離線辨識...');

        if (!this.worker) {
            // 初始化 Tesseract
            this.worker = await Tesseract.createWorker({
                logger: m => console.log('Tesseract:', m.status, m.progress)
            });
            await this.worker.loadLanguage('chi_tra+eng');
            await this.worker.initialize('chi_tra+eng');
        }

        let imageInput = image;
        if (image instanceof HTMLCanvasElement) {
            imageInput = image.toDataURL('image/png');
        }

        const result = await this.worker.recognize(imageInput);
        const text = result.data.text;

        // 使用傳統解析方法
        const cardInfo = this.parseCardInfo(text);

        return {
            raw: text,
            parsed: cardInfo,
            confidence: result.data.confidence || 70,
            engine: 'Tesseract.js (離線)'
        };
    }

    /**
     * 解析名片文字並提取資訊 - 傳統演算法（用於 Tesseract 結果）
     */
    parseCardInfo(text) {
        console.log('=== 開始解析名片 ===');
        console.log('原始文字:', text);

        // 預處理文字
        const cleanedText = this.preprocessText(text);
        const lines = cleanedText.split('\n').map(line => line.trim()).filter(line => line.length > 0);

        console.log('處理後的行數:', lines.length);

        const cardInfo = {
            name: '',
            title: '',
            company: '',
            phone: '',
            email: ''
        };

        // ===== 正則表達式定義 =====

        // Email（更精確的匹配）
        const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;

        // 電話號碼模式
        const phonePatterns = {
            // 台灣手機 09xx-xxx-xxx 或 09xxxxxxxx
            mobile: /(?:\+?886[\s.-]?)?0?9\d{2}[\s.-]?\d{3}[\s.-]?\d{3}/g,
            // 市話 0x-xxxx-xxxx
            landline: /(?:\+?886[\s.-]?)?0[2-8][\s.-]?\d{3,4}[\s.-]?\d{4}/g,
            // 帶有標籤的電話
            labeled: /(?:電話|手機|Tel|Phone|Mobile|Cell|TEL|M|T)[\s.:：]*([\d\s\-+().]+)/gi,
            // 傳真
            fax: /(?:傳真|Fax|FAX|F)[\s.:：]*([\d\s\-+().]+)/gi
        };

        // ===== 關鍵字定義 =====

        // 職稱關鍵字（按優先順序）
        const titleKeywords = {
            executive: ['董事長', '總經理', '執行長', '營運長', '技術長', '財務長', '創辦人', '負責人',
                'CEO', 'CTO', 'CFO', 'COO', 'CMO', 'CIO', 'Chairman', 'President', 'Founder'],
            senior: ['副總經理', '副總', '協理', '總監', '處長', '廠長',
                'VP', 'SVP', 'EVP', 'Director', 'General Manager'],
            middle: ['經理', '襄理', '課長', '科長', '組長', '主任', '店長',
                'Manager', 'Supervisor', 'Lead', 'Head'],
            junior: ['專員', '工程師', '設計師', '業務', '行銷', '企劃', '秘書', '助理', '顧問',
                'Engineer', 'Designer', 'Sales', 'Marketing', 'Consultant', 'Specialist',
                'Analyst', 'Developer', 'Administrator', 'Coordinator'],
            professional: ['醫師', '律師', '會計師', '建築師', '講師', '教授', '研究員',
                'Doctor', 'Attorney', 'Lawyer', 'Accountant', 'Professor', 'Researcher']
        };

        // 公司關鍵字
        const companyKeywords = [
            // 中文公司類型
            '股份有限公司', '有限公司', '企業有限公司', '科技有限公司',
            '集團', '企業', '公司', '科技', '事業', '工業', '貿易', '實業',
            '銀行', '證券', '保險', '投資', '創投', '基金',
            '醫院', '診所', '藥局', '學校', '大學', '學院',
            '協會', '基金會', '商行', '行號', '工作室', '事務所',
            // 英文公司類型
            'Inc.', 'Inc', 'Corp.', 'Corp', 'Corporation', 'Ltd.', 'Ltd',
            'LLC', 'L.L.C.', 'Company', 'Co.', 'Co', 'Group', 'Holdings',
            'Technology', 'Tech', 'Solutions', 'Services', 'Systems', 'Software',
            'International', 'Global', 'Enterprise', 'Industries', 'Partners',
            'Ventures', 'Capital', 'Bank', 'Insurance', 'Securities'
        ];

        // 地址關鍵字（需要排除）
        const addressKeywords = [
            '路', '街', '巷', '弄', '號', '樓', '區', '市', '縣', '鄉', '鎮', '村', '里',
            '郵遞區號', '郵編',
            'Road', 'Rd.', 'Street', 'St.', 'Avenue', 'Ave.', 'Boulevard', 'Blvd.',
            'Floor', 'F.', 'Suite', 'Room', 'Building', 'Bldg.'
        ];

        // 網址關鍵字（需要排除）
        const websiteKeywords = ['www.', 'http://', 'https://', '.com', '.tw', '.org', '.net'];

        // ===== 開始解析 =====

        let phones = [];
        let processedLines = [];
        let candidateNames = [];

        // 第一輪：逐行分析並分類
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            let lineInfo = {
                text: line,
                type: null,
                priority: 0,
                index: i
            };

            // 1. 檢查 Email
            const emailMatch = line.match(emailRegex);
            if (emailMatch) {
                if (!cardInfo.email) {
                    cardInfo.email = emailMatch[0].toLowerCase();
                }
                lineInfo.type = 'email';
                processedLines.push(lineInfo);
                continue;
            }

            // 2. 檢查網址（排除）
            if (websiteKeywords.some(kw => line.toLowerCase().includes(kw))) {
                lineInfo.type = 'website';
                processedLines.push(lineInfo);
                continue;
            }

            // 3. 檢查傳真（排除）
            const faxMatch = line.match(phonePatterns.fax);
            if (faxMatch) {
                lineInfo.type = 'fax';
                processedLines.push(lineInfo);
                continue;
            }

            // 4. 檢查電話
            let foundPhone = false;
            const mobileMatch = line.match(phonePatterns.mobile);
            const landlineMatch = line.match(phonePatterns.landline);
            const labeledMatch = line.match(phonePatterns.labeled);

            if (mobileMatch) {
                phones.push({ number: mobileMatch[0], type: 'mobile', priority: 2 });
                foundPhone = true;
            }
            if (landlineMatch && !mobileMatch) {
                phones.push({ number: landlineMatch[0], type: 'landline', priority: 1 });
                foundPhone = true;
            }
            if (labeledMatch && !mobileMatch && !landlineMatch) {
                phones.push({ number: labeledMatch[0], type: 'labeled', priority: 0 });
                foundPhone = true;
            }

            if (foundPhone) {
                lineInfo.type = 'phone';
                processedLines.push(lineInfo);
                continue;
            }

            // 5. 檢查地址（排除）
            const isAddress = addressKeywords.some(kw => line.includes(kw));
            if (isAddress) {
                lineInfo.type = 'address';
                processedLines.push(lineInfo);
                continue;
            }

            // 6. 檢查公司名稱
            let isCompany = false;
            for (const keyword of companyKeywords) {
                if (line.toLowerCase().includes(keyword.toLowerCase())) {
                    // 確保不是單純只有關鍵字
                    if (line.length > keyword.length + 1) {
                        if (!cardInfo.company || line.length > cardInfo.company.length) {
                            cardInfo.company = line;
                        }
                        lineInfo.type = 'company';
                        isCompany = true;
                        break;
                    }
                }
            }

            if (isCompany) {
                processedLines.push(lineInfo);
                continue;
            }

            // 7. 檢查職稱
            let isTitle = false;
            for (const [level, keywords] of Object.entries(titleKeywords)) {
                for (const keyword of keywords) {
                    if (line.includes(keyword)) {
                        if (!cardInfo.title) {
                            cardInfo.title = line;
                        }
                        lineInfo.type = 'title';
                        lineInfo.priority = level === 'executive' ? 4 :
                            level === 'senior' ? 3 :
                                level === 'middle' ? 2 : 1;
                        isTitle = true;
                        break;
                    }
                }
                if (isTitle) break;
            }

            if (isTitle) {
                processedLines.push(lineInfo);
                continue;
            }

            // 8. 剩餘的行可能是姓名
            lineInfo.type = 'unknown';
            processedLines.push(lineInfo);
        }

        // ===== 第二輪：智慧姓名識別 =====

        for (const lineInfo of processedLines) {
            if (lineInfo.type === 'unknown') {
                const line = lineInfo.text;
                const score = this.calculateNameScore(line, lineInfo.index);

                if (score > 0) {
                    candidateNames.push({
                        text: line,
                        score: score,
                        index: lineInfo.index
                    });
                }
            }
        }

        // 選擇最佳姓名候選
        if (candidateNames.length > 0) {
            candidateNames.sort((a, b) => b.score - a.score);
            cardInfo.name = candidateNames[0].text;
            console.log('姓名候選:', candidateNames);
        }

        // ===== 選擇最佳電話 =====

        if (phones.length > 0) {
            // 優先選擇手機
            phones.sort((a, b) => b.priority - a.priority);
            cardInfo.phone = this.formatPhoneNumber(phones[0].number);
            console.log('電話候選:', phones);
        }

        // ===== 後處理清理 =====

        cardInfo.name = this.cleanName(cardInfo.name);
        cardInfo.title = this.cleanTitle(cardInfo.title);
        cardInfo.company = this.cleanCompany(cardInfo.company);
        cardInfo.email = this.cleanText(cardInfo.email);

        console.log('=== 解析結果 ===', cardInfo);
        return cardInfo;
    }

    /**
     * 預處理文字
     */
    preprocessText(text) {
        return text
            // 統一換行符
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n')
            // 移除多餘空白
            .replace(/[ \t]+/g, ' ')
            // 移除特殊字符
            .replace(/[\u200B-\u200D\uFEFF]/g, '')
            // 統一全形符號
            .replace(/：/g, ':')
            .replace(/（/g, '(')
            .replace(/）/g, ')')
            .replace(/【/g, '[')
            .replace(/】/g, ']');
    }

    /**
     * 計算姓名可能性分數
     */
    calculateNameScore(text, lineIndex) {
        let score = 0;

        // 長度檢查（中文名 2-4 字，英文名 2-30 字元）
        if (text.length < 2 || text.length > 30) return 0;

        // 檢查是否包含數字（姓名通常不含數字）
        if (/\d/.test(text)) return 0;

        // 檢查是否包含特殊符號
        if (/[@#$%^&*()_+=\[\]{}|\\:";'<>?,./]/.test(text)) return 0;

        // 純中文名字 (2-4 字) - 高分
        const pureChineseMatch = text.match(/^[\u4e00-\u9fff]{2,4}$/);
        if (pureChineseMatch) {
            score += 50;
        }

        // 中文姓名（可能含英文）
        const chineseMatch = text.match(/[\u4e00-\u9fff]/g);
        if (chineseMatch && chineseMatch.length >= 2 && chineseMatch.length <= 4) {
            score += 30;
        }

        // 英文名字格式 (First Last 或 FIRST LAST)
        const englishNameMatch = text.match(/^[A-Z][a-z]+\s+[A-Z][a-z]+$/);
        if (englishNameMatch) {
            score += 40;
        }

        // 位置加分（通常姓名在前幾行）
        if (lineIndex === 0) score += 15;
        else if (lineIndex === 1) score += 10;
        else if (lineIndex === 2) score += 5;

        // 長度適中加分
        if (text.length >= 2 && text.length <= 10) score += 10;

        // 包含空格的英文名
        if (/^[A-Za-z\s]+$/.test(text) && text.includes(' ')) {
            score += 20;
        }

        // 常見中文姓氏加分
        const commonSurnames = ['陳', '林', '黃', '張', '李', '王', '吳', '劉', '蔡', '楊',
            '許', '鄭', '謝', '郭', '洪', '曾', '邱', '廖', '賴', '周'];
        if (commonSurnames.some(s => text.startsWith(s))) {
            score += 20;
        }

        return score;
    }

    /**
     * 清理姓名
     */
    cleanName(name) {
        if (!name) return '';
        return name
            .replace(/\s+/g, ' ')
            .replace(/[|/\\]/g, '')
            .replace(/^\s*姓名\s*[:：]\s*/i, '')
            .replace(/^\s*Name\s*[:：]\s*/i, '')
            .trim();
    }

    /**
     * 清理職稱
     */
    cleanTitle(title) {
        if (!title) return '';
        return title
            .replace(/\s+/g, ' ')
            .replace(/^[\s|/\\]+/, '')
            .replace(/[\s|/\\]+$/, '')
            .replace(/^\s*職稱\s*[:：]\s*/i, '')
            .replace(/^\s*Title\s*[:：]\s*/i, '')
            .trim();
    }

    /**
     * 清理公司名稱
     */
    cleanCompany(company) {
        if (!company) return '';
        return company
            .replace(/\s+/g, ' ')
            .replace(/^[\s|/\\]+/, '')
            .replace(/[\s|/\\]+$/, '')
            .replace(/^\s*公司\s*[:：]\s*/i, '')
            .replace(/^\s*Company\s*[:：]\s*/i, '')
            .trim();
    }

    /**
     * 清理文字
     */
    cleanText(text) {
        if (!text) return '';
        return text.replace(/\s+/g, ' ').replace(/[|]/g, '').trim();
    }

    /**
     * 格式化電話號碼
     */
    formatPhoneNumber(phone) {
        // 移除所有非數字字符（保留 +）
        let digits = phone.replace(/[^\d+]/g, '');

        // 處理 +886 格式
        if (digits.startsWith('+886')) {
            digits = '0' + digits.substring(4);
        } else if (digits.startsWith('886')) {
            digits = '0' + digits.substring(3);
        }

        // 格式化手機號碼
        if (digits.length === 10 && digits.startsWith('09')) {
            return `${digits.slice(0, 4)}-${digits.slice(4, 7)}-${digits.slice(7)}`;
        }

        // 格式化市話
        if (digits.length >= 9 && digits.startsWith('0')) {
            if (digits.startsWith('02')) {
                return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`;
            } else if (digits.length === 9) {
                return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
            } else if (digits.length === 10) {
                return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
            }
        }

        return digits;
    }

    /**
     * 終止 Worker
     */
    async terminate() {
        if (this.worker) {
            await this.worker.terminate();
            this.worker = null;
        }
    }
}

export default OCRProcessor;

import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';

// Настройка абсолютных путей для ES-модулей
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 2727;

// Строгая настройка CORS для защиты API S INVOICE
const allowedOrigins = [
    'https://s.yeee.kz', 
    'http://s.yeee.kz', 
    'http://localhost:3000', 
    'http://localhost:2727', 
    'http://127.0.0.1:2727'
];

app.use(cors({
    origin: function (origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
        } else {
            console.warn(`[CORS WARN] Блокировка неразрешенного источника: ${origin}`);
            callback(new Error('CORS Policy: Access denied'));
        }
    }
}));

app.use(express.json());

// Раздача статики фронтенда (папка public)
app.use(express.static(path.join(__dirname, 'public')));

// ============================================================================
// АРХИТЕКТУРА БАЗЫ ДАННЫХ (Файловая JSON DB) И ПУТИ
// ============================================================================
const DB_DIR = path.join(__dirname, 'data');
const SELLER_DB_PATH = path.join(DB_DIR, 'seller.json');
const PRODUCTS_DB_PATH = path.join(DB_DIR, 'products.json');
const BUYERS_DB_PATH = path.join(DB_DIR, 'buyers.json');

// Переменная пути к шаблону Word
const TEMPLATE_PATH = path.join(__dirname, 'template.docx');

// Функция безопасной инициализации файловой структуры
const initDB = () => {
    try {
        if (!fs.existsSync(DB_DIR)) {
            fs.mkdirSync(DB_DIR, { recursive: true });
            console.log('[DB INIT] Директория баз данных создана успешно.');
        }

        if (!fs.existsSync(SELLER_DB_PATH)) {
            const defaultSeller = {
                seller_bin: "140240021186",
                seller_kpp: "17",
                seller_iban: "KZ22722S000001455222",
                seller_name: 'ТОО "Форстрейд"',
                seller_bank_name: 'АО "Kaspi Bank"',
                seller_bik: "CASPKZKA",
                seller_bank_code: "710"
            };
            fs.writeFileSync(SELLER_DB_PATH, JSON.stringify(defaultSeller, null, 4), 'utf-8');
            console.log('[DB INIT] База реквизитов продавца (seller.json) создана.');
        }

        if (!fs.existsSync(PRODUCTS_DB_PATH)) {
            fs.writeFileSync(PRODUCTS_DB_PATH, JSON.stringify([], null, 4), 'utf-8');
            console.log('[DB INIT] База товаров (products.json) создана.');
        }

        if (!fs.existsSync(BUYERS_DB_PATH)) {
            fs.writeFileSync(BUYERS_DB_PATH, JSON.stringify([], null, 4), 'utf-8');
            console.log('[DB INIT] База покупателей (buyers.json) создана.');
        }
    } catch (error) {
        console.error('[DB FATAL ERROR] Ошибка инициализации файловой базы данных:', error);
        process.exit(1); // Останавливаем сервер, если БД не может быть создана
    }
};

// Запуск инициализации при старте
initDB();

// Вспомогательные методы чтения/записи (с защитой от поврежденных файлов)
const readDB = (filePath, defaultData) => {
    try {
        if (!fs.existsSync(filePath)) return defaultData;
        const data = fs.readFileSync(filePath, 'utf-8');
        return JSON.parse(data);
    } catch (error) {
        console.error(`[DB READ ERROR] Ошибка чтения файла ${filePath}:`, error.message);
        return defaultData;
    }
};

const writeDB = (filePath, data) => {
    try {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 4), 'utf-8');
        return true;
    } catch (error) {
        console.error(`[DB WRITE ERROR] Ошибка записи в файл ${filePath}:`, error.message);
        return false;
    }
};

// ============================================================================
// REST API S INVOICE
// ============================================================================

// 1. Получение реквизитов компании
app.get('/api/seller', (req, res) => {
    const sellerConfig = readDB(SELLER_DB_PATH, {});
    res.status(200).json({ success: true, data: sellerConfig });
});

// 2. Обновление реквизитов компании
app.put('/api/seller', (req, res) => {
    const newData = req.body;
    if (!newData || typeof newData !== 'object' || Array.isArray(newData)) {
        return res.status(400).json({ success: false, message: 'Некорректный формат данных реквизитов' });
    }
    
    const isSaved = writeDB(SELLER_DB_PATH, newData);
    if (isSaved) {
        res.status(200).json({ success: true, message: 'Реквизиты успешно обновлены', data: newData });
    } else {
        res.status(500).json({ success: false, message: 'Ошибка сохранения реквизитов на сервере' });
    }
});

// 3. Умный поиск товаров (с лимитом для производительности)
app.get('/api/products/search', (req, res) => {
    const query = req.query.q?.trim().toLowerCase() || '';
    const products = readDB(PRODUCTS_DB_PATH, []);
    
    if (!query) {
        return res.status(200).json({ success: true, data: products.slice(0, 50) });
    }

    const filtered = products.filter(p => p.name && p.name.toLowerCase().includes(query));
    res.status(200).json({ success: true, data: filtered.slice(0, 50) });
});

// 4. Умный поиск покупателей по названию или БИН
app.get('/api/buyers/search', (req, res) => {
    const query = req.query.q?.trim().toLowerCase() || '';
    const buyers = readDB(BUYERS_DB_PATH, []);
    
    if (!query) {
        return res.status(200).json({ success: true, data: buyers.slice(0, 50) });
    }

    const filtered = buyers.filter(b => 
        (b.name && b.name.toLowerCase().includes(query)) || 
        (b.bin && b.bin.includes(query))
    );
    res.status(200).json({ success: true, data: filtered.slice(0, 50) });
});

// 5. Ядро: Генерация документа и машинное обучение БД
app.post('/api/invoice/generate', (req, res) => {
    try {
        const { buyer, items, invoice_number, invoice_date } = req.body;

        // Валидация входных данных
        if (!buyer || typeof buyer !== 'object') {
            return res.status(400).json({ success: false, message: 'Отсутствуют или некорректны данные покупателя' });
        }
        if (!items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: 'Список товаров не может быть пустым' });
        }
        if (!fs.existsSync(TEMPLATE_PATH)) {
            console.error('[GENERATE ERROR] Файл шаблона не найден по пути:', TEMPLATE_PATH);
            return res.status(500).json({ success: false, message: 'Системная ошибка: шаблон документа не найден' });
        }

        const sellerConfig = readDB(SELLER_DB_PATH, {});
        const productsDB = readDB(PRODUCTS_DB_PATH, []);
        const buyersDB = readDB(BUYERS_DB_PATH, []);
        
        let productsUpdated = false;
        let buyersUpdated = false;
        
        let totalSum = 0;

        // Обработка и сохранение данных покупателя
        const safeBuyerName = buyer.name ? buyer.name.trim() : 'Неизвестный покупатель';
        if (safeBuyerName !== 'Неизвестный покупатель') {
            const existingBuyerIndex = buyersDB.findIndex(b => b.name.toLowerCase() === safeBuyerName.toLowerCase());
            
            const buyerDataToSave = {
                name: safeBuyerName,
                bin: buyer.bin ? buyer.bin.trim() : '',
                address: buyer.address ? buyer.address.trim() : '',
                phone: buyer.phone ? buyer.phone.trim() : '',
                contact: buyer.contact ? buyer.contact.trim() : ''
            };

            if (existingBuyerIndex === -1) {
                buyersDB.push(buyerDataToSave);
                buyersUpdated = true;
            } else {
                buyersDB[existingBuyerIndex] = { ...buyersDB[existingBuyerIndex], ...buyerDataToSave };
                buyersUpdated = true;
            }
        }
        
        // Обработка позиций и пересчет на стороне сервера (trust no one)
        const processedItems = items.map((item, index) => {
            const rawQty = String(item.qty).replace(/\s/g, '');
            const rawPrice = String(item.price).replace(/\s/g, '');
            
            const qty = parseFloat(rawQty) || 0;
            const price = parseFloat(rawPrice) || 0;
            const itemTotal = qty * price;
            
            totalSum += itemTotal;

            const safeName = item.name ? item.name.trim() : 'Неизвестный товар';
            const safeType = item.type ? item.type.trim() : 'шт';

            // Самообучение базы товаров
            const existingProductIndex = productsDB.findIndex(p => p.name.toLowerCase() === safeName.toLowerCase());
            if (existingProductIndex === -1 && safeName !== 'Неизвестный товар') {
                productsDB.push({
                    name: safeName,
                    type: safeType,
                    lastPrice: price
                });
                productsUpdated = true;
            } else if (existingProductIndex !== -1) {
                productsDB[existingProductIndex].lastPrice = price;
                productsUpdated = true;
            }

            return {
                index: index + 1,
                item_name: safeName,
                item_qty: qty.toString(),
                item_type: safeType,
                item_price: new Intl.NumberFormat('ru-RU').format(price),
                item_total: new Intl.NumberFormat('ru-RU').format(itemTotal)
            };
        });

        // Асинхронное сохранение обновленных баз
        if (productsUpdated) {
            setTimeout(() => writeDB(PRODUCTS_DB_PATH, productsDB), 0);
        }
        if (buyersUpdated) {
            setTimeout(() => writeDB(BUYERS_DB_PATH, buyersDB), 0);
        }

        // Расчет НДС (16% из суммы)
        const vatRate = 16; 
        const totalVat = (totalSum * vatRate) / (100 + vatRate);

        // Автогенерация номера счета (если пусто)
        const autoNumber = `${Math.floor(100000 + Math.random() * 900000)}/1`;

        // Генерация локального времени
        const getFallbackDate = () => {
            const now = new Date();
            const options = { 
                timeZone: 'Asia/Almaty', 
                day: '2-digit', month: '2-digit', year: 'numeric',
                hour: '2-digit', minute: '2-digit', second: '2-digit'
            };
            return now.toLocaleString('ru-RU', options).replace(',', '');
        };

        // Сборка финального контекста для шаблонизатора
        const templateData = {
            ...sellerConfig,
            invoice_number: invoice_number || autoNumber,
            invoice_date: invoice_date || getFallbackDate(),
            
            buyer_name: buyer.name || '',
            buyer_bin: buyer.bin || '',
            buyer_address: buyer.address || '',
            buyer_phone: buyer.phone || '',
            buyer_contact: buyer.contact || '',
            
            items: processedItems,
            
            // Количество УНИКАЛЬНЫХ наименований
            total_qty: processedItems.length.toString(),
            
            total_vat: new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(totalVat),
            total_sum: new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(totalSum)
        };

        // Работа с docxtemplater
        const content = fs.readFileSync(TEMPLATE_PATH, 'binary');
        const zip = new PizZip(content);
        
        const doc = new Docxtemplater(zip, {
            delimiters: { start: '{', end: '}' }, // Кастомные одинарные скобки {data}
            paragraphLoop: true,
            linebreaks: true,
        });

        doc.render(templateData);

        const buf = doc.getZip().generate({
            type: 'nodebuffer',
            compression: 'DEFLATE',
        });

        // ИСПРАВЛЕНИЕ: Безопасное формирование имени файла (RFC 5987)
        // 1. Очищаем номер от любых пробелов или спецсимволов
        const cleanInvoiceNumber = String(templateData.invoice_number).replace(/[^a-zA-Z0-9_-]/g, '_');
        
        // 2. ASCII версия имени файла (латиница)
        const asciiFileName = `Invoice_${cleanInvoiceNumber}.docx`;
        
        // 3. UTF-8 закодированная версия имени файла (для кириллицы "Счет")
        const utf8FileName = encodeURIComponent(`Счет_${cleanInvoiceNumber}.docx`);

        // Устанавливаем заголовки по спецификации RFC 5987 (браузер сам выберет правильный)
        res.setHeader('Content-Disposition', `attachment; filename="${asciiFileName}"; filename*=UTF-8''${utf8FileName}`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        res.status(200).send(buf);

    } catch (error) {
        console.error('[GENERATE FATAL ERROR] Ошибка обработки документа:', error);
        res.status(500).json({ success: false, message: 'Критическая ошибка сервера при генерации DOCX', error: error.message });
    }
});

// SPA Fallback: Все неизвестные GET запросы отправляем на index.html
app.get('*path', (req, res) => {
    const indexPath = path.join(__dirname, 'public', 'index.html');
    if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
    } else {
        res.status(404).send('S INVOICE Frontend not found. Положите index.html в папку public.');
    }
});

// Глобальный обработчик ошибок
app.use((err, req, res, next) => {
    console.error('[SERVER ERROR]', err.stack);
    res.status(500).json({ success: false, message: 'Внутренняя ошибка сервера' });
});

app.listen(PORT, () => {
    console.log(`=========================================`);
    console.log(`🚀 S INVOICE API запущен на порту: ${PORT}`);
    console.log(`📡 Доступ разрешен для: ${allowedOrigins.join(', ')}`);
    console.log(`=========================================`);
});
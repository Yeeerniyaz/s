/**
 * S INVOICE - API Service Module
 * Архитектурный слой для взаимодействия с Backend (server.js)
 */

// Динамически определяем базовый URL (работает и на localhost, и на s.yeee.kz)
const BASE_URL = window.location.origin;

/**
 * Глобальный обработчик ошибок API
 * @param {Response} response - Объект ответа fetch
 * @param {string} defaultMessage - Сообщение по умолчанию
 */
async function handleApiError(response, defaultMessage) {
    let errorMessage = defaultMessage;
    try {
        const errorData = await response.json();
        if (errorData && errorData.message) {
            errorMessage = errorData.message;
        }
    } catch (e) {
        // Если сервер вернул не JSON (например, упал с 500 HTML)
        console.error('[API] Не удалось распарсить ошибку:', e);
    }
    throw new Error(errorMessage);
}

export const API = {
    /**
     * Получить реквизиты компании (продавца)
     * @returns {Promise<Object>} Данные продавца
     */
    async getSeller() {
        try {
            const response = await fetch(`${BASE_URL}/api/seller`, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                }
            });

            if (!response.ok) {
                await handleApiError(response, 'Ошибка при получении реквизитов продавца');
            }

            const result = await response.json();
            return result.data;
        } catch (error) {
            console.error('[API GET SELLER ERROR]', error);
            throw error;
        }
    },

    /**
     * Сохранить (обновить) реквизиты компании
     * @param {Object} sellerData - Объект с новыми реквизитами
     * @returns {Promise<Object>} Обновленные данные
     */
    async updateSeller(sellerData) {
        try {
            const response = await fetch(`${BASE_URL}/api/seller`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },
                body: JSON.stringify(sellerData)
            });

            if (!response.ok) {
                await handleApiError(response, 'Ошибка при сохранении реквизитов');
            }

            const result = await response.json();
            return result.data;
        } catch (error) {
            console.error('[API PUT SELLER ERROR]', error);
            throw error;
        }
    },

    /**
     * Умный поиск товаров (для автокомплита)
     * @param {string} query - Строка поиска (название товара)
     * @returns {Promise<Array>} Массив найденных товаров
     */
    async searchProducts(query = '') {
        try {
            // Кодируем запрос, чтобы спецсимволы не сломали URL
            const encodedQuery = encodeURIComponent(query.trim());
            const response = await fetch(`${BASE_URL}/api/products/search?q=${encodedQuery}`, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                }
            });

            if (!response.ok) {
                await handleApiError(response, 'Ошибка при поиске товаров');
            }

            const result = await response.json();
            return result.data || [];
        } catch (error) {
            console.error('[API SEARCH PRODUCTS ERROR]', error);
            throw error;
        }
    },

    /**
     * НОВОЕ: Умный поиск покупателей (для автокомплита реквизитов клиента)
     * @param {string} query - Строка поиска (название или БИН)
     * @returns {Promise<Array>} Массив найденных покупателей
     */
    async searchBuyers(query = '') {
        try {
            const encodedQuery = encodeURIComponent(query.trim());
            const response = await fetch(`${BASE_URL}/api/buyers/search?q=${encodedQuery}`, {
                method: 'GET',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                }
            });

            if (!response.ok) {
                await handleApiError(response, 'Ошибка при поиске покупателей');
            }

            const result = await response.json();
            return result.data || [];
        } catch (error) {
            console.error('[API SEARCH BUYERS ERROR]', error);
            throw error;
        }
    },

    /**
     * Сгенерировать и скачать счет (DOCX)
     * @param {Object} invoiceData - Полный объект данных счета (buyer, items, meta)
     * @returns {Promise<void>} Ничего не возвращает, инициирует скачивание файла браузером
     */
    async generateInvoice(invoiceData) {
        try {
            const response = await fetch(`${BASE_URL}/api/invoice/generate`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(invoiceData)
            });

            if (!response.ok) {
                // Если сервер вернул ошибку, это скорее всего JSON, а не файл
                await handleApiError(response, 'Ошибка при генерации документа');
            }

            // Получаем бинарные данные файла (Blob)
            const blob = await response.blob();
            
            // Пытаемся вытащить имя файла из заголовка Content-Disposition, если сервер его передал
            let filename = `Счет_${invoiceData.invoice_number || Date.now()}.docx`;
            const disposition = response.headers.get('Content-Disposition');
            if (disposition && disposition.includes('filename="')) {
                const matches = /filename="([^"]+)"/.exec(disposition);
                if (matches != null && matches[1]) {
                    filename = matches[1];
                }
            }

            // Создаем временную ссылку в памяти браузера
            const downloadUrl = window.URL.createObjectURL(blob);
            
            // Создаем невидимый элемент <a> для имитации клика пользователя
            const a = document.createElement('a');
            a.style.display = 'none';
            a.href = downloadUrl;
            a.download = filename;
            
            document.body.appendChild(a);
            a.click(); // Триггерим скачивание
            
            // Убираем за собой мусор из DOM и памяти
            window.URL.revokeObjectURL(downloadUrl);
            document.body.removeChild(a);
            
        } catch (error) {
            console.error('[API GENERATE INVOICE ERROR]', error);
            throw error;
        }
    }
};
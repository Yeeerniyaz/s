/**
 * S INVOICE - Core Application Logic (Redesign 2.0)
 * Архитектура: Vanilla JS с однонаправленным потоком данных (State -> DOM)
 * Mobile-First подход, работа с Grid-карточками вместо таблиц
 */

import { API } from './api.js';

// ============================================================================
// 1. УПРАВЛЕНИЕ СОСТОЯНИЕМ (STATE MANAGEMENT)
// ============================================================================
const AppState = {
    items: [],          // Массив позиций в счете
    productsDB: [],     // Кэш базы товаров для автоподстановки цены
    buyersDB: [],       // Кэш базы покупателей для автоподстановки реквизитов
    totalSum: 0,        // Итоговая сумма
    totalVat: 0,        // Сумма НДС (16%)
    vatRate: 16         // Ставка НДС по умолчанию
};

// ============================================================================
// 2. КЭШИРОВАНИЕ DOM-ЭЛЕМЕНТОВ
// ============================================================================
const DOM = {
    // Метаданные и Покупатель
    buyerName: document.getElementById('buyer_name'),
    buyerBin: document.getElementById('buyer_bin'),
    buyerPhone: document.getElementById('buyer_phone'),
    buyerAddress: document.getElementById('buyer_address'),
    buyerContact: document.getElementById('buyer_contact'),
    invoiceNumber: document.getElementById('invoice_number'),
    invoiceDate: document.getElementById('invoice_date'),
    buyerSuggestions: document.getElementById('buyer-suggestions'),

    // Контейнер товаров и кнопки добавления (Desktop + Mobile)
    itemsContainer: document.getElementById('itemsContainer'),
    addItemBtnDesktop: document.getElementById('addItemBtnDesktop'),
    addItemBtnMobile: document.getElementById('addItemBtnMobile'),

    // Итоги
    displayTotalSum: document.getElementById('displayTotalSum'),
    displayTotalVat: document.getElementById('displayTotalVat'),
    generateInvoiceBtn: document.getElementById('generateInvoiceBtn'),

    // Подсказки товаров
    productSuggestions: document.getElementById('product-suggestions'),

    // Модальное окно реквизитов продавца
    sellerModal: document.getElementById('sellerModal'),
    openSellerModalBtn: document.getElementById('openSellerModalBtn'),
    closeModalIcon: document.getElementById('closeModalIcon'),
    closeModalBtn: document.getElementById('closeModalBtn'),
    saveSellerBtn: document.getElementById('saveSellerBtn'),

    // Инпуты внутри модального окна
    sellerName: document.getElementById('seller_name'),
    sellerBin: document.getElementById('seller_bin'),
    sellerKpp: document.getElementById('seller_kpp'),
    sellerIban: document.getElementById('seller_iban'),
    sellerBankName: document.getElementById('seller_bank_name'),
    sellerBik: document.getElementById('seller_bik'),
    sellerBankCode: document.getElementById('seller_bank_code')
};

// ============================================================================
// 3. УТИЛИТЫ И ХЕЛПЕРЫ
// ============================================================================

// Генерация уникального ID для строк карточек (защита от багов при удалении)
const generateId = () => '_' + Math.random().toString(36).substring(2, 9);

// Форматирование чисел для красивого отображения (1 000 000)
const formatMoney = (amount) => {
    return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(amount);
};

// Установка сегодняшней даты с учетом часового пояса
const setTodayDate = () => {
    const today = new Date();
    const offset = today.getTimezoneOffset() * 60000;
    const localISOTime = (new Date(today - offset)).toISOString().slice(0, 10);
    DOM.invoiceDate.value = localISOTime;
};

// ============================================================================
// 4. БИЗНЕС-ЛОГИКА: КАРТОЧКИ ТОВАРОВ И МАТЕМАТИКА
// ============================================================================

/**
 * Пересчет итоговых сумм на основе текущего состояния AppState.items
 */
const calculateTotals = () => {
    let sum = 0;
    AppState.items.forEach(item => {
        const qty = parseFloat(item.qty) || 0;
        const price = parseFloat(item.price) || 0;
        sum += (qty * price);
    });

    AppState.totalSum = sum;
    AppState.totalVat = (sum * AppState.vatRate) / (100 + AppState.vatRate);

    // Обновляем DOM
    DOM.displayTotalSum.textContent = `${formatMoney(AppState.totalSum)} ₸`;
    DOM.displayTotalVat.textContent = `${formatMoney(AppState.totalVat)} ₸`;
};

/**
 * Добавление новой пустой позиции в состояние и перерисовка
 */
const addInvoiceItem = () => {
    AppState.items.push({
        id: generateId(),
        name: '',
        type: 'шт',
        qty: 1,
        price: 0
    });
    renderItemsGrid();
};

/**
 * Удаление позиции по ID и перерисовка
 */
const removeInvoiceItem = (id) => {
    // Защита: оставляем хотя бы одну карточку
    if (AppState.items.length <= 1) {
        alert("В счете должна быть как минимум одна позиция.");
        return;
    }
    AppState.items = AppState.items.filter(item => item.id !== id);
    calculateTotals();
    renderItemsGrid();
};

/**
 * Обновление данных конкретной карточки (реактивность)
 */
const updateItemField = (id, field, value) => {
    const itemIndex = AppState.items.findIndex(item => item.id === id);
    if (itemIndex > -1) {
        AppState.items[itemIndex][field] = value;

        // Интеллектуальная автоподстановка товара: если изменили имя, ищем его в базе
        if (field === 'name') {
            const foundProduct = AppState.productsDB.find(
                p => p.name.toLowerCase() === value.toLowerCase().trim()
            );

            if (foundProduct) {
                AppState.items[itemIndex].type = foundProduct.type || 'шт';
                AppState.items[itemIndex].price = foundProduct.lastPrice || 0;
                renderItemsGrid(); // Полная перерисовка для отображения подтянутых данных
                return;
            }
        }

        calculateTotals();

        // Точечное обновление суммы карточки в DOM без полной перерисовки (оптимизация)
        if (field === 'qty' || field === 'price') {
            const card = document.querySelector(`.item-card[data-row-id="${id}"]`);
            if (card) {
                const qty = parseFloat(AppState.items[itemIndex].qty) || 0;
                const price = parseFloat(AppState.items[itemIndex].price) || 0;
                const rowTotalDisplay = card.querySelector('.row-total-display');
                if (rowTotalDisplay) {
                    rowTotalDisplay.textContent = `${formatMoney(qty * price)} ₸`;
                }
            }
        }
    }
};

/**
 * Рендеринг сетки карточек товаров на основе AppState.items (Redesign 2.0)
 */
const renderItemsGrid = () => {
    DOM.itemsContainer.innerHTML = ''; // Очищаем контейнер

    AppState.items.forEach((item) => {
        const rowTotal = (parseFloat(item.qty) || 0) * (parseFloat(item.price) || 0);
        const card = document.createElement('div');
        card.className = 'item-card';
        card.setAttribute('data-row-id', item.id);

        card.innerHTML = `
            <div class="form-group field-name">
                <label>Наименование товара / услуги</label>
                <input type="text" class="input-name" data-id="${item.id}" value="${item.name}" list="product-suggestions" placeholder="Начните вводить...">
            </div>
            <div class="form-group field-type">
                <label>Ед.</label>
                <input type="text" class="input-type" data-id="${item.id}" value="${item.type}">
            </div>
            <div class="form-group field-qty">
                <label>Кол-во</label>
                <input type="number" min="0" step="1" class="input-qty" data-id="${item.id}" value="${item.qty}">
            </div>
            <div class="form-group field-price">
                <label>Цена (₸)</label>
                <input type="number" min="0" step="0.01" class="input-price" data-id="${item.id}" value="${item.price}">
            </div>
            <div class="field-total">
                <div class="item-total-display row-total-display">${formatMoney(rowTotal)} ₸</div>
            </div>
            <div class="field-action">
                <button class="btn-danger-text btn-remove" data-id="${item.id}" title="Удалить позицию">&times;</button>
            </div>
        `;

        DOM.itemsContainer.appendChild(card);
    });

    attachItemEvents();
    calculateTotals();
};

/**
 * Делегирование событий для инпутов внутри карточек
 */
const attachItemEvents = () => {
    document.querySelectorAll('.input-name').forEach(input => {
        input.addEventListener('input', (e) => updateItemField(e.target.dataset.id, 'name', e.target.value));
    });
    document.querySelectorAll('.input-type').forEach(input => {
        input.addEventListener('input', (e) => updateItemField(e.target.dataset.id, 'type', e.target.value));
    });
    document.querySelectorAll('.input-qty').forEach(input => {
        input.addEventListener('input', (e) => updateItemField(e.target.dataset.id, 'qty', e.target.value));
    });
    document.querySelectorAll('.input-price').forEach(input => {
        input.addEventListener('input', (e) => updateItemField(e.target.dataset.id, 'price', e.target.value));
    });
    document.querySelectorAll('.btn-remove').forEach(btn => {
        btn.addEventListener('click', (e) => removeInvoiceItem(e.target.dataset.id));
    });
};

// ============================================================================
// 5. ИНТЕГРАЦИЯ С API И АВТОЗАПОЛНЕНИЕ ПОКУПАТЕЛЕЙ
// ============================================================================

/**
 * Загрузка базы товаров для подсказок
 */
const loadProductSuggestions = async () => {
    try {
        const products = await API.searchProducts('');
        AppState.productsDB = products;

        DOM.productSuggestions.innerHTML = '';
        products.forEach(product => {
            const option = document.createElement('option');
            option.value = product.name;
            option.textContent = `Цена: ${formatMoney(product.lastPrice)} ₸`;
            DOM.productSuggestions.appendChild(option);
        });
    } catch (error) {
        console.error('Ошибка загрузки базы товаров:', error);
    }
};

/**
 * Загрузка базы покупателей для автозаполнения реквизитов
 */
const loadBuyerSuggestions = async () => {
    try {
        const buyers = await API.searchBuyers('');
        AppState.buyersDB = buyers;

        DOM.buyerSuggestions.innerHTML = '';
        buyers.forEach(buyer => {
            const option = document.createElement('option');
            option.value = buyer.name;
            option.textContent = `БИН: ${buyer.bin || 'Нет БИН'}`;
            DOM.buyerSuggestions.appendChild(option);
        });
    } catch (error) {
        console.error('Ошибка загрузки базы покупателей:', error);
    }
};

/**
 * Слушатель ввода имени покупателя. Если найдено совпадение в базе — автозаполняем поля.
 */
DOM.buyerName.addEventListener('input', (e) => {
    const inputValue = e.target.value.trim().toLowerCase();
    const matchedBuyer = AppState.buyersDB.find(b => b.name.toLowerCase() === inputValue);

    if (matchedBuyer) {
        // Подставляем данные только если они есть в базе, пустые поля не стираем без надобности
        if (matchedBuyer.bin) DOM.buyerBin.value = matchedBuyer.bin;
        if (matchedBuyer.phone) DOM.buyerPhone.value = matchedBuyer.phone;
        if (matchedBuyer.address) DOM.buyerAddress.value = matchedBuyer.address;
        if (matchedBuyer.contact) DOM.buyerContact.value = matchedBuyer.contact;
    }
});

/**
 * Загрузка реквизитов продавца в модальное окно
 */
const loadSellerToModal = async () => {
    try {
        const seller = await API.getSeller();
        if (seller) {
            DOM.sellerName.value = seller.seller_name || '';
            DOM.sellerBin.value = seller.seller_bin || '';
            DOM.sellerKpp.value = seller.seller_kpp || '';
            DOM.sellerIban.value = seller.seller_iban || '';
            DOM.sellerBankName.value = seller.seller_bank_name || '';
            DOM.sellerBik.value = seller.seller_bik || '';
            DOM.sellerBankCode.value = seller.seller_bank_code || '';
        }
    } catch (error) {
        alert('Не удалось загрузить реквизиты продавца.');
    }
};

/**
 * Сохранение реквизитов продавца
 */
const saveSellerFromModal = async () => {
    const originalText = DOM.saveSellerBtn.textContent;
    DOM.saveSellerBtn.disabled = true;
    DOM.saveSellerBtn.textContent = 'Сохранение...';

    const payload = {
        seller_name: DOM.sellerName.value.trim(),
        seller_bin: DOM.sellerBin.value.trim(),
        seller_kpp: DOM.sellerKpp.value.trim(),
        seller_iban: DOM.sellerIban.value.trim(),
        seller_bank_name: DOM.sellerBankName.value.trim(),
        seller_bik: DOM.sellerBik.value.trim(),
        seller_bank_code: DOM.sellerBankCode.value.trim()
    };

    try {
        await API.updateSeller(payload);
        closeSellerModal();
        alert('Реквизиты вашей компании успешно обновлены!');
    } catch (error) {
        alert(`Ошибка при сохранении: ${error.message}`);
    } finally {
        DOM.saveSellerBtn.disabled = false;
        DOM.saveSellerBtn.textContent = originalText;
    }
};

/**
 * Сбор данных со страницы и генерация DOCX
 */
const handleGenerateInvoice = async () => {
    const buyerName = DOM.buyerName.value.trim();
    if (!buyerName) {
        alert('Обязательное поле: укажите наименование компании-покупателя.');
        DOM.buyerName.focus();
        return;
    }

    const validItems = AppState.items.filter(item => item.name.trim() !== '' && parseFloat(item.qty) > 0);
    if (validItems.length === 0) {
        alert('В счете должна быть хотя бы одна заполненная позиция с названием и количеством больше нуля.');
        return;
    }

    const payload = {
        invoice_number: DOM.invoiceNumber.value.trim(),
        invoice_date: DOM.invoiceDate.value.split('-').reverse().join('.'), // Превращаем YYYY-MM-DD в DD.MM.YYYY
        buyer: {
            name: buyerName,
            bin: DOM.buyerBin.value.trim(),
            phone: DOM.buyerPhone.value.trim(),
            address: DOM.buyerAddress.value.trim(),
            contact: DOM.buyerContact.value.trim()
        },
        items: validItems
    };

    const originalText = DOM.generateInvoiceBtn.textContent;
    DOM.generateInvoiceBtn.disabled = true;
    DOM.generateInvoiceBtn.textContent = '⏳ Генерация документа...';

    try {
        await API.generateInvoice(payload);

        // Перезапрашиваем базы, так как бэкенд мог самообучиться новым товарам и покупателям
        await Promise.all([
            loadProductSuggestions(),
            loadBuyerSuggestions()
        ]);

    } catch (error) {
        alert(`Критическая ошибка генерации: ${error.message}`);
    } finally {
        DOM.generateInvoiceBtn.disabled = false;
        DOM.generateInvoiceBtn.textContent = originalText;
    }
};

// ============================================================================
// 6. УПРАВЛЕНИЕ UI (МОДАЛКИ И СОБЫТИЯ)
// ============================================================================

const openSellerModal = () => {
    loadSellerToModal();
    DOM.sellerModal.classList.add('active');
};

const closeSellerModal = () => {
    DOM.sellerModal.classList.remove('active');
};

window.addEventListener('click', (e) => {
    if (e.target === DOM.sellerModal) closeSellerModal();
});

// Назначение обработчиков
DOM.openSellerModalBtn.addEventListener('click', openSellerModal);
DOM.closeModalIcon.addEventListener('click', closeSellerModal);
DOM.closeModalBtn.addEventListener('click', closeSellerModal);
DOM.saveSellerBtn.addEventListener('click', saveSellerFromModal);
DOM.generateInvoiceBtn.addEventListener('click', handleGenerateInvoice);

// Оба события (с десктопа и мобильной плавающей кнопки) вызывают одну функцию
DOM.addItemBtnDesktop.addEventListener('click', addInvoiceItem);
DOM.addItemBtnMobile.addEventListener('click', addInvoiceItem);

// ============================================================================
// 7. BOOTSTRAP ПРИЛОЖЕНИЯ
// ============================================================================
const initApp = async () => {
    console.log('🚀 S INVOICE Core Initialized (Redesign 2.0)');
    setTodayDate();

    // Параллельная загрузка баз данных для ускорения старта
    await Promise.all([
        loadProductSuggestions(),
        loadBuyerSuggestions()
    ]);

    // Создаем первую пустую карточку товара
    addInvoiceItem();
};

// Запуск при полной загрузке DOM
document.addEventListener('DOMContentLoaded', initApp);
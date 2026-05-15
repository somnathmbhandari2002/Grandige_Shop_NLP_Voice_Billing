(function () {
    const DB_NAME = 'grandige_angadi_offline';
    const DB_VERSION = 1;
    const META_STORE = 'meta';
    const MAIN_PRODUCTS_STORE = 'main_products';
    const BRANCH_INVENTORY_STORE = 'branch_inventory';
    const PENDING_MAIN_SALES_STORE = 'pending_main_sales';
    const PENDING_BRANCH_SALES_STORE = 'pending_branch_sales';
    const CARTS_STORE = 'cart_drafts';

    let dbPromise = null;

    function openDb() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);
            request.onupgradeneeded = () => {
                const db = request.result;
                if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE, { keyPath: 'key' });
                if (!db.objectStoreNames.contains(MAIN_PRODUCTS_STORE)) db.createObjectStore(MAIN_PRODUCTS_STORE, { keyPath: 'id' });
                if (!db.objectStoreNames.contains(BRANCH_INVENTORY_STORE)) db.createObjectStore(BRANCH_INVENTORY_STORE, { keyPath: 'key' });
                if (!db.objectStoreNames.contains(PENDING_MAIN_SALES_STORE)) db.createObjectStore(PENDING_MAIN_SALES_STORE, { keyPath: 'sale_uuid' });
                if (!db.objectStoreNames.contains(PENDING_BRANCH_SALES_STORE)) db.createObjectStore(PENDING_BRANCH_SALES_STORE, { keyPath: 'sale_uuid' });
                if (!db.objectStoreNames.contains(CARTS_STORE)) db.createObjectStore(CARTS_STORE, { keyPath: 'key' });
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        return dbPromise;
    }

    async function withStore(storeName, mode, fn) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, mode);
            const store = tx.objectStore(storeName);
            const result = fn(store, tx);
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    }

    async function getAll(storeName) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const req = store.getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    }

    async function get(storeName, key) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const req = store.get(key);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
    }

    function generateUuid() {
        if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
        return `sale-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    }

    function getDeviceId() {
        let deviceId = localStorage.getItem('offline_device_id');
        if (!deviceId) {
            deviceId = generateUuid();
            localStorage.setItem('offline_device_id', deviceId);
        }
        return deviceId;
    }

    function offlineInvoice(prefix) {
        const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
        return `OFF-${prefix}-${stamp}`;
    }

    async function putMany(storeName, records) {
        await withStore(storeName, 'readwrite', (store) => {
            records.forEach((record) => store.put(record));
        });
    }

    async function clearStore(storeName) {
        await withStore(storeName, 'readwrite', (store) => {
            store.clear();
        });
    }

    async function cacheMainProducts(products) {
        const stamped = products.map((product) => ({ ...product, cached_at: new Date().toISOString() }));
        await clearStore(MAIN_PRODUCTS_STORE);
        await putMany(MAIN_PRODUCTS_STORE, stamped);
        await setMeta('main_products_last_sync', new Date().toISOString());
    }

    async function getMainProducts() {
        return getAll(MAIN_PRODUCTS_STORE);
    }

    async function cacheBranchInventory(branchId, items) {
        const stamped = items.map((item) => ({
            ...item,
            branch_id: branchId,
            key: `${branchId}:${item.product_id}`,
            cached_at: new Date().toISOString(),
        }));
        const existing = await getAll(BRANCH_INVENTORY_STORE);
        const remaining = existing.filter((item) => item.branch_id !== branchId);
        await clearStore(BRANCH_INVENTORY_STORE);
        await putMany(BRANCH_INVENTORY_STORE, remaining.concat(stamped));
        await setMeta(`branch_inventory_last_sync:${branchId}`, new Date().toISOString());
    }

    async function getBranchInventory(branchId) {
        const all = await getAll(BRANCH_INVENTORY_STORE);
        return all.filter((item) => item.branch_id === branchId);
    }

    async function saveCartDraft(key, value) {
        await withStore(CARTS_STORE, 'readwrite', (store) => {
            store.put({ key, value, updated_at: new Date().toISOString() });
        });
    }

    async function loadCartDraft(key) {
        const record = await get(CARTS_STORE, key);
        return record ? record.value : null;
    }

    async function clearCartDraft(key) {
        await withStore(CARTS_STORE, 'readwrite', (store) => {
            store.delete(key);
        });
    }

    async function setMeta(key, value) {
        await withStore(META_STORE, 'readwrite', (store) => {
            store.put({ key, value });
        });
    }

    async function getMeta(key) {
        const record = await get(META_STORE, key);
        return record ? record.value : null;
    }

    async function decrementMainStock(items) {
        const products = await getMainProducts();
        const map = new Map(products.map((p) => [p.id, { ...p }]));
        items.forEach((item) => {
            const product = map.get(item.product_id);
            if (product) product.quantity = Math.max(0, Number(product.quantity || 0) - Number(item.quantity || 0));
        });
        await cacheMainProducts(Array.from(map.values()));
    }

    async function decrementBranchStock(branchId, items) {
        const inventory = await getBranchInventory(branchId);
        const map = new Map(inventory.map((p) => [p.product_id, { ...p }]));
        items.forEach((item) => {
            const product = map.get(item.product_id);
            if (product) {
                product.quantity = Math.max(0, Number(product.quantity || 0) - Number(item.quantity || 0));
                product.total_sold = Number(product.total_sold || 0) + Number(item.quantity || 0);
            }
        });
        await cacheBranchInventory(branchId, Array.from(map.values()));
    }

    async function queueMainSale(sale) {
        const sale_uuid = sale.sale_uuid || generateUuid();
        const record = {
            ...sale,
            sale_uuid,
            device_id: sale.device_id || getDeviceId(),
            client_created_at: sale.client_created_at || new Date().toISOString(),
            client_invoice_number: sale.client_invoice_number || offlineInvoice('MAIN'),
            sync_state: 'pending',
        };
        await withStore(PENDING_MAIN_SALES_STORE, 'readwrite', (store) => {
            store.put(record);
        });
        await decrementMainStock(record.items || []);
        return record;
    }

    async function queueBranchSale(sale) {
        const sale_uuid = sale.sale_uuid || generateUuid();
        const record = {
            ...sale,
            sale_uuid,
            device_id: sale.device_id || getDeviceId(),
            client_created_at: sale.client_created_at || new Date().toISOString(),
            client_invoice_number: sale.client_invoice_number || offlineInvoice(sale.branch_id || 'BRANCH'),
            sync_state: 'pending',
        };
        await withStore(PENDING_BRANCH_SALES_STORE, 'readwrite', (store) => {
            store.put(record);
        });
        await decrementBranchStock(record.branch_id, record.items || []);
        return record;
    }

    async function getPendingCounts() {
        return {
            main_sales: (await getAll(PENDING_MAIN_SALES_STORE)).length,
            branch_sales: (await getAll(PENDING_BRANCH_SALES_STORE)).length,
        };
    }

    async function removePending(storeName, saleUuid) {
        await withStore(storeName, 'readwrite', (store) => {
            store.delete(saleUuid);
        });
    }

    async function syncMainSales() {
        const pending = await getAll(PENDING_MAIN_SALES_STORE);
        if (!pending.length || !navigator.onLine) return [];
        const response = await fetch('/api/sync/main-sales', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sales: pending }),
        });
        if (!response.ok) throw new Error('Failed to sync main sales');
        const data = await response.json();
        for (const result of data.results || []) {
            await removePending(PENDING_MAIN_SALES_STORE, result.sale_uuid);
        }
        return data.results || [];
    }

    async function syncBranchSales() {
        const pending = await getAll(PENDING_BRANCH_SALES_STORE);
        if (!pending.length || !navigator.onLine) return [];
        const response = await fetch('/api/sync/branch-sales', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sales: pending }),
        });
        if (!response.ok) throw new Error('Failed to sync branch sales');
        const data = await response.json();
        for (const result of data.results || []) {
            await removePending(PENDING_BRANCH_SALES_STORE, result.sale_uuid);
        }
        return data.results || [];
    }

    async function syncAll() {
        const [main, branch] = await Promise.all([syncMainSales(), syncBranchSales()]);
        return { main, branch };
    }

    window.OfflineBilling = {
        init: openDb,
        getDeviceId,
        generateUuid,
        offlineInvoice,
        cacheMainProducts,
        getMainProducts,
        cacheBranchInventory,
        getBranchInventory,
        queueMainSale,
        queueBranchSale,
        syncAll,
        syncMainSales,
        syncBranchSales,
        getPendingCounts,
        saveCartDraft,
        loadCartDraft,
        clearCartDraft,
        getMeta,
        setMeta,
    };
})();

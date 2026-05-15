const SHOP = {
    name: 'ಗ್ರಂದಿಗೆ ಅಂಗಡಿ',
    nameEn: 'Grandige Angadi',
    phone: '9449776092',
    tagline: 'Bookstore & Stationery',
};

let billingProducts = [];
let cart = [];
const MAIN_CART_DRAFT_KEY = 'main-billing-cart';

function getQtyStep(unit) {
    return unit === 'kg' ? 0.25 : 1;
}

function calculateGstLine(price, quantity, gstPercent = 0) {
    const taxable = Math.round(Number(price || 0) * Number(quantity || 0) * 100) / 100;
    const gst = Math.round(taxable * Number(gstPercent || 0)) / 100;
    return {
        taxable_amount: taxable,
        gst_amount: gst,
        total: Math.round((taxable + gst) * 100) / 100,
    };
}

function refreshCartItemTotals(item) {
    const gstLine = calculateGstLine(item.price, item.quantity, item.gst_percent);
    item.taxable_amount = gstLine.taxable_amount;
    item.gst_amount = gstLine.gst_amount;
    item.total = gstLine.total;
}

function applyProductTaxToCartItem(item, product) {
    if (!item || !product) return;
    item.gst_number = product.gst_number || '';
    item.gst_percent = Number(product.gst_percent || 0);
    item.max_qty = product.quantity;
    item.unit = product.unit;
    refreshCartItemTotals(item);
}

function syncCartItemsWithProducts() {
    if (!cart.length || !billingProducts.length) return;
    const productsById = new Map(billingProducts.map((product) => [product.id, product]));
    cart.forEach((item) => {
        applyProductTaxToCartItem(item, productsById.get(item.product_id));
    });
    renderCart();
}

async function updateSyncStatus() {
    const statusEl = document.getElementById('syncStatusMain');
    if (!statusEl || !window.OfflineBilling) return;
    const pending = await OfflineBilling.getPendingCounts();
    if (!navigator.onLine) {
        statusEl.className = 'badge badge-warning';
        statusEl.textContent = `Offline - ${pending.main_sales} pending`;
        return;
    }
    if (pending.main_sales > 0) {
        statusEl.className = 'badge badge-info';
        statusEl.textContent = `Online - syncing ${pending.main_sales}`;
        return;
    }
    statusEl.className = 'badge badge-success';
    statusEl.textContent = 'Online - synced';
}

async function trySyncPendingSales() {
    if (!window.OfflineBilling || !navigator.onLine) {
        await updateSyncStatus();
        return [];
    }
    await updateSyncStatus();
    try {
        const results = await OfflineBilling.syncMainSales();
        if (results.length) {
            showToast(`${results.length} pending sale(s) synced`, 'success');
        }
        return results;
    } catch (error) {
        showToast('Pending sales will retry when connection stabilizes', 'warning');
        return [];
    } finally {
        await updateSyncStatus();
    }
}

async function loadBillingProducts(search = '') {
    try {
        if (navigator.onLine) {
            let url = '/api/products/';
            if (search) url += `?search=${encodeURIComponent(search)}`;
            billingProducts = await apiCall(url);
            await OfflineBilling.cacheMainProducts(billingProducts);
        } else {
            const cached = await OfflineBilling.getMainProducts();
            billingProducts = search
                ? cached.filter((p) =>
                    [p.name, p.name_kn, p.brand].join(' ').toLowerCase().includes(search.toLowerCase())
                )
                : cached;
        }
        renderProductGrid(billingProducts);
        syncCartItemsWithProducts();
    } catch (e) {
        const cached = await OfflineBilling.getMainProducts();
        billingProducts = search
            ? cached.filter((p) =>
                [p.name, p.name_kn, p.brand].join(' ').toLowerCase().includes(search.toLowerCase())
            )
            : cached;
        renderProductGrid(billingProducts);
        syncCartItemsWithProducts();
    }
    updateVoiceContext();
}

function updateVoiceContext() {
    if (!window.VoiceInput) return;
    const categories = [...new Set(billingProducts.map((p) => p.category).filter(Boolean))];
    VoiceInput.setContext({ products: billingProducts, categories });
}

function renderProductGrid(products) {
    const grid = document.getElementById('productGrid');
    if (!grid) return;

    if (products.length === 0) {
        grid.innerHTML = '<div class="empty-state"><h3>No products available offline</h3></div>';
        return;
    }

    grid.innerHTML = products.map((p) => {
        const stockClass = p.quantity <= p.min_stock ? 'low' : '';
        const disabled = p.quantity <= 0 ? 'style="opacity:0.5;pointer-events:none;"' : '';
        return `
        <div class="product-tile" onclick="addToCart('${p.id}')" ${disabled}>
            <h4 title="${p.name}">${p.name}</h4>
            ${p.name_kn ? `<small style="color:var(--text-muted);font-size:0.75rem">${p.name_kn}</small>` : ''}
            <div class="price">${formatCurrency(p.price)}${p.unit === 'kg' ? '/kg' : ''}</div>
            <div class="stock ${stockClass}">Stock: ${p.quantity} ${p.unit}${p.quantity <= 0 ? ' (Out of Stock)' : ''}</div>
        </div>`;
    }).join('');
}

async function persistCartDraft() {
    if (!window.OfflineBilling) return;
    await OfflineBilling.saveCartDraft(MAIN_CART_DRAFT_KEY, {
        cart,
        customerName: document.getElementById('customerName')?.value || 'Walk-in Customer',
        customerPhone: document.getElementById('customerPhone')?.value || '',
        paymentMethod: document.getElementById('paymentMethod')?.value || 'cash',
        discount: document.getElementById('discountInput')?.value || '0',
        paidAmount: document.getElementById('paidAmount')?.value || '',
    });
}

async function restoreCartDraft() {
    const draft = await OfflineBilling.loadCartDraft(MAIN_CART_DRAFT_KEY);
    if (!draft) return;
    cart = draft.cart || [];
    document.getElementById('customerName').value = draft.customerName || 'Walk-in Customer';
    document.getElementById('customerPhone').value = draft.customerPhone || '';
    document.getElementById('paymentMethod').value = draft.paymentMethod || 'cash';
    document.getElementById('discountInput').value = draft.discount || '0';
    document.getElementById('paidAmount').value = draft.paidAmount || '';
    renderCart();
}

function addToCart(productId) {
    const product = billingProducts.find((p) => p.id === productId);
    if (!product || product.quantity <= 0) return;

    const step = getQtyStep(product.unit);
    const existing = cart.find((item) => item.product_id === productId);
    if (existing) {
        applyProductTaxToCartItem(existing, product);
        if (existing.quantity + step > product.quantity) {
            showToast(`Only ${product.quantity} ${product.unit} available`, 'warning');
            return;
        }
        existing.quantity = Math.round((existing.quantity + step) * 100) / 100;
        refreshCartItemTotals(existing);
    } else {
        const gstLine = calculateGstLine(product.price, step, product.gst_percent);
        cart.push({
            product_id: product.id,
            product_name: product.name,
            price: product.price,
            gst_number: product.gst_number || '',
            gst_percent: Number(product.gst_percent || 0),
            quantity: step,
            taxable_amount: gstLine.taxable_amount,
            gst_amount: gstLine.gst_amount,
            total: gstLine.total,
            max_qty: product.quantity,
            unit: product.unit,
        });
    }
    renderCart();
    showToast(`${product.name} added to cart`, 'info');
}

function updateCartQty(productId, delta) {
    const item = cart.find((i) => i.product_id === productId);
    if (!item) return;

    const step = getQtyStep(item.unit);
    const actualDelta = delta * step;
    const newQty = Math.round((item.quantity + actualDelta) * 100) / 100;
    if (newQty <= 0) {
        removeFromCart(productId);
        return;
    }
    if (newQty > item.max_qty) {
        showToast(`Only ${item.max_qty} ${item.unit} available`, 'warning');
        return;
    }
    item.quantity = newQty;
    refreshCartItemTotals(item);
    renderCart();
}

function setCartQty(productId, value) {
    const item = cart.find((i) => i.product_id === productId);
    if (!item) return;
    const qty = parseFloat(value);
    if (isNaN(qty) || qty <= 0) return;
    if (qty > item.max_qty) {
        showToast(`Only ${item.max_qty} ${item.unit} available`, 'warning');
        return;
    }
    item.quantity = Math.round(qty * 100) / 100;
    refreshCartItemTotals(item);
    renderCart();
}

function removeFromCart(productId) {
    cart = cart.filter((i) => i.product_id !== productId);
    renderCart();
}

function renderCart() {
    const container = document.getElementById('cartItems');
    const summaryContainer = document.getElementById('cartSummary');
    if (!container) return;

    if (cart.length === 0) {
        container.innerHTML = `
            <div class="empty-state" style="padding:24px">
                <h3>Cart is empty</h3>
                <p>Click on products to add them</p>
            </div>`;
        summaryContainer.innerHTML = '';
        persistCartDraft();
        return;
    }

    container.innerHTML = cart.map((item) => {
        const step = getQtyStep(item.unit);
        const isKg = item.unit === 'kg';
        return `
        <div class="cart-item">
            <div class="cart-item-info">
                <h4>${item.product_name}</h4>
                <p>${formatCurrency(item.price)}/${item.unit} x ${item.quantity} ${item.unit}${item.gst_percent ? ` + GST ${item.gst_percent}% (${formatCurrency(item.gst_amount)})` : ''}</p>
            </div>
            <div class="cart-item-qty">
                <button class="qty-btn" onclick="updateCartQty('${item.product_id}', -1)">-</button>
                <input type="number" value="${item.quantity}" step="${step}" min="${step}" max="${item.max_qty}"
                    onchange="setCartQty('${item.product_id}', this.value)"
                    style="width:${isKg ? '60' : '40'}px;text-align:center;font-weight:600;border:1px solid var(--border);border-radius:4px;padding:2px">
                <button class="qty-btn" onclick="updateCartQty('${item.product_id}', 1)">+</button>
                <span style="font-size:0.7rem;color:var(--text-muted)">${item.unit}</span>
            </div>
            <div class="cart-item-price">${formatCurrency(item.total)}</div>
            <button class="btn btn-sm btn-icon" onclick="removeFromCart('${item.product_id}')" style="color:var(--danger);background:none;border:none;cursor:pointer;font-size:1.2rem;flex-shrink:0;min-width:28px;">x</button>
        </div>`;
    }).join('');

    const subtotal = cart.reduce((sum, item) => sum + item.total, 0);
    const taxableSubtotal = cart.reduce((sum, item) => sum + (item.taxable_amount || item.price * item.quantity), 0);
    const gstTotal = cart.reduce((sum, item) => sum + (item.gst_amount || 0), 0);
    const discount = parseFloat(document.getElementById('discountInput')?.value || 0);
    const grandTotal = subtotal - discount;

    summaryContainer.innerHTML = `
        <div class="cart-summary">
            <div class="summary-row">
                <span>Taxable (${cart.length} items)</span>
                <span>${formatCurrency(taxableSubtotal)}</span>
            </div>
            <div class="summary-row">
                <span>GST</span>
                <span>${formatCurrency(gstTotal)}</span>
            </div>
            <div class="summary-row">
                <span>Discount</span>
                <span>- ${formatCurrency(discount)}</span>
            </div>
            <div class="summary-row total">
                <span>Grand Total</span>
                <span>${formatCurrency(grandTotal)}</span>
            </div>
        </div>
    `;
    persistCartDraft();
}

async function completeSale() {
    if (cart.length === 0) {
        showToast('Cart is empty!', 'error');
        return;
    }

    const customerName = document.getElementById('customerName')?.value || 'Walk-in Customer';
    const customerPhone = document.getElementById('customerPhone')?.value?.trim() || '';
    const paymentMethod = document.getElementById('paymentMethod')?.value || 'cash';
    const discount = parseFloat(document.getElementById('discountInput')?.value || 0);
    const subtotal = cart.reduce((sum, item) => sum + item.total, 0);

    if (discount >= subtotal) {
        showToast('Discount cannot be equal to or exceed the subtotal!', 'error');
        return;
    }

    const totalAmount = subtotal - discount;
    const paidAmount = parseFloat(document.getElementById('paidAmount')?.value || totalAmount);
    if (paidAmount < totalAmount) {
        showToast('Paid amount is less than total!', 'error');
        return;
    }

    const changeAmt = Math.round(Math.max(0, paidAmount - totalAmount));
    let changeDenominations = null;
    if (changeAmt > 0) {
        let denomCounted = 0;
        document.querySelectorAll('.denom-input').forEach((el) => {
            denomCounted += (parseInt(el.dataset.denom, 10) || 0) * (parseInt(el.value, 10) || 0);
        });
        if (denomCounted === changeAmt) {
            changeDenominations = {};
            document.querySelectorAll('.denom-input').forEach((el) => {
                const denom = el.dataset.denom;
                const count = parseInt(el.value, 10) || 0;
                if (count > 0) changeDenominations[denom] = count;
            });
            if (!Object.keys(changeDenominations).length) changeDenominations = null;
        }
    }

    const queuedSale = await OfflineBilling.queueMainSale({
        items: cart.map((item) => ({
            product_id: item.product_id,
            product_name: item.product_name,
            quantity: item.quantity,
            price: item.price,
            taxable_amount: item.taxable_amount,
            gst_number: item.gst_number,
            gst_percent: item.gst_percent,
            gst_amount: item.gst_amount,
            total: item.total,
            unit: item.unit,
        })),
        customer_name: customerName,
        customer_phone: customerPhone,
        payment_method: paymentMethod,
        discount,
        total_amount: totalAmount,
        paid_amount: paidAmount,
        change_denominations: changeDenominations,
    });

    showInvoice({
        ...queuedSale,
        invoice_number: queuedSale.client_invoice_number,
        paid_amount: paidAmount,
        change_amount: Math.max(0, paidAmount - totalAmount),
        created_at: queuedSale.client_created_at,
    });

    cart = [];
    renderCart();
    await OfflineBilling.clearCartDraft(MAIN_CART_DRAFT_KEY);

    document.getElementById('customerName').value = 'Walk-in Customer';
    document.getElementById('customerPhone').value = '';
    document.getElementById('discountInput').value = '0';
    document.getElementById('paidAmount').value = '';
    document.getElementById('changeAmount').textContent = 'Rs.0.00';
    const denomSection = document.getElementById('denomSection');
    if (denomSection) denomSection.style.display = 'none';
    clearDenominations();

    if (navigator.onLine) {
        const synced = await trySyncPendingSales();
        const matched = synced.find((item) => item.sale_uuid === queuedSale.sale_uuid);
        if (matched) {
            showToast(`Sale saved and synced as ${matched.invoice_number}`, 'success');
        } else {
            showToast('Sale saved locally and will sync shortly', 'warning');
        }
    } else {
        showToast('Sale saved offline and queued for sync', 'warning');
    }

    await loadBillingProducts(document.getElementById('billingSearch')?.value || '');
}

function showInvoice(sale) {
    const modal = document.getElementById('invoiceModal');
    if (!modal) return;

    const invoiceNo = sale.invoice_number || sale.client_invoice_number || 'Pending Sync';
    const invoiceBody = document.getElementById('invoiceBody');
    const taxableSubtotal = sale.items.reduce((sum, item) => sum + (item.taxable_amount || item.price * item.quantity), 0);
    const gstTotal = sale.items.reduce((sum, item) => sum + (item.gst_amount || 0), 0);
    invoiceBody.innerHTML = `
        <div style="text-align:center;margin-bottom:20px">
            <h2 style="font-family:'Noto Sans Kannada',sans-serif;color:var(--primary)">${SHOP.name}</h2>
            <p style="color:var(--text-muted)">${SHOP.nameEn} - ${SHOP.tagline}</p>
            <p style="color:var(--text-muted);font-size:0.8rem">Phone ${SHOP.phone}</p>
            <hr style="margin:12px 0;border-color:var(--border)">
        </div>
        <div style="display:flex;justify-content:space-between;margin-bottom:16px;font-size:0.85rem">
            <div>
                <strong>Invoice:</strong> ${invoiceNo}<br>
                <strong>Customer:</strong> ${sale.customer_name}
                ${sale.customer_phone ? `<br><strong>Phone:</strong> ${sale.customer_phone}` : ''}
            </div>
            <div style="text-align:right">
                <strong>Date:</strong> ${formatDateTime(sale.created_at)}<br>
                <strong>Payment:</strong> ${sale.payment_method.toUpperCase()}
            </div>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:0.85rem;margin-bottom:16px">
            <thead>
                <tr style="border-bottom:2px solid var(--border)">
                    <th style="text-align:left;padding:8px 4px">Item</th>
                    <th style="text-align:center;padding:8px 4px">Qty</th>
                    <th style="text-align:right;padding:8px 4px">Price</th>
                    <th style="text-align:right;padding:8px 4px">GST</th>
                    <th style="text-align:right;padding:8px 4px">Total</th>
                </tr>
            </thead>
            <tbody>
                ${sale.items.map((item) => `
                    <tr style="border-bottom:1px solid var(--border)">
                        <td style="padding:8px 4px">${item.product_name}</td>
                        <td style="text-align:center;padding:8px 4px">${item.quantity} ${item.unit || ''}</td>
                        <td style="text-align:right;padding:8px 4px">${formatCurrency(item.price)}</td>
                        <td style="text-align:right;padding:8px 4px">${item.gst_percent || 0}%<br><small>${formatCurrency(item.gst_amount || 0)}</small>${item.gst_number ? `<br><small>${item.gst_number}</small>` : ''}</td>
                        <td style="text-align:right;padding:8px 4px">${formatCurrency(item.total)}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
        <div style="border-top:2px solid var(--border);padding-top:12px">
            <div style="display:flex;justify-content:space-between;margin-bottom:4px">
                <span>Subtotal</span><span>${formatCurrency(sale.total_amount + sale.discount)}</span>
            </div>
            ${gstTotal > 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:4px">
                <span>Taxable Amount</span><span>${formatCurrency(taxableSubtotal)}</span>
            </div>
            <div style="display:flex;justify-content:space-between;margin-bottom:4px">
                <span>GST Total</span><span>${formatCurrency(gstTotal)}</span>
            </div>` : ''}
            ${sale.discount > 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:4px;color:var(--accent)">
                <span>Discount</span><span>- ${formatCurrency(sale.discount)}</span>
            </div>` : ''}
            <div style="display:flex;justify-content:space-between;font-size:1.2rem;font-weight:700;color:var(--primary);margin-top:8px;padding-top:8px;border-top:2px solid var(--primary)">
                <span>Total</span><span>${formatCurrency(sale.total_amount)}</span>
            </div>
            <div style="display:flex;justify-content:space-between;margin-top:8px;font-size:0.85rem">
                <span>Paid</span><span>${formatCurrency(sale.paid_amount)}</span>
            </div>
            ${sale.change_amount > 0 ? `<div style="display:flex;justify-content:space-between;font-size:0.85rem;color:var(--accent)">
                <span>Change</span><span>${formatCurrency(sale.change_amount)}</span>
            </div>` : ''}
        </div>
        <div style="text-align:center;margin-top:24px;color:var(--text-muted);font-size:0.8rem">
            <p>Thank you for your purchase!</p>
            ${sale.sale_uuid ? `<p style="margin-top:6px">Ref: ${sale.sale_uuid}</p>` : ''}
        </div>
    `;

    modal.classList.add('active');
}

function closeInvoiceModal() {
    const modal = document.getElementById('invoiceModal');
    if (modal) modal.classList.remove('active');
}

function buildWhatsAppUrl(sale) {
    let phone = (sale.customer_phone || '').replace(/\D/g, '');
    if (phone.length === 10) phone = '91' + phone;
    const invoiceNo = sale.invoice_number || sale.client_invoice_number || 'Pending Sync';
    const items = sale.items.map((i) => `  ${i.product_name} x ${i.quantity}${i.unit ? ' ' + i.unit : ''} = Rs.${i.total.toFixed(2)}`).join('\n');
    const msg = `*${SHOP.name} - Invoice*\nInvoice: ${invoiceNo}\nCustomer: ${sale.customer_name}\nDate: ${new Date(sale.created_at).toLocaleString('en-IN')}\nPayment: ${sale.payment_method.toUpperCase()}\nItems:\n${items}\nTotal: Rs.${sale.total_amount.toFixed(2)}\nPaid: Rs.${sale.paid_amount.toFixed(2)}\nThank you!`;
    return `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(msg)}`;
}

function buildInvoicePrintDocument(content, title = 'Grandige Angadi Invoice') {
    return `
        <!DOCTYPE html>
        <html>
        <head>
            <title>${title}</title>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Kannada:wght@400;500;600;700&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
            <style>
                :root {
                    --ink: #24150b;
                    --muted: #7d6d62;
                    --line: #eaded3;
                    --brand: #8B4513;
                    --brand-dark: #4A2C0A;
                    --paper: #fffaf4;
                    --soft: #f8efe6;
                    --success: #1f7a34;
                }

                * {
                    box-sizing: border-box;
                    print-color-adjust: exact;
                    -webkit-print-color-adjust: exact;
                }

                body {
                    margin: 0;
                    min-height: 100vh;
                    background: #efe5da;
                    color: var(--ink);
                    font-family: 'Inter', 'Noto Sans Kannada', sans-serif;
                    font-size: 12px;
                    line-height: 1.45;
                }

                .print-page {
                    width: 100%;
                    min-height: 100vh;
                    padding: 24px;
                    display: flex;
                    justify-content: center;
                    align-items: flex-start;
                }

                .receipt {
                    width: min(100%, 430px);
                    background: white;
                    border: 1px solid var(--line);
                    border-radius: 16px;
                    box-shadow: 0 18px 50px rgba(74, 44, 10, 0.18);
                    overflow: hidden;
                }

                .receipt-top {
                    height: 10px;
                    background: linear-gradient(90deg, var(--brand-dark), var(--brand), #d49a45);
                }

                .receipt-inner {
                    padding: 22px 24px 18px;
                }

                .receipt-inner h2 {
                    margin: 0 0 4px !important;
                    font-size: 26px !important;
                    line-height: 1.15 !important;
                    color: var(--brand) !important;
                    letter-spacing: 0 !important;
                }

                .receipt-inner p {
                    margin: 2px 0;
                }

                .receipt-inner hr {
                    border: 0 !important;
                    border-top: 1px dashed #cbb7a5 !important;
                    margin: 16px 0 !important;
                }

                .receipt-inner table {
                    width: 100% !important;
                    border-collapse: separate !important;
                    border-spacing: 0 !important;
                    margin: 14px 0 16px !important;
                    overflow: hidden;
                    border: 1px solid var(--line);
                    border-radius: 10px;
                    font-size: 11.5px !important;
                }

                .receipt-inner thead tr {
                    background: var(--soft) !important;
                }

                .receipt-inner th {
                    padding: 10px 8px !important;
                    color: #68442a !important;
                    font-size: 10.5px !important;
                    text-transform: uppercase;
                    letter-spacing: 0.04em;
                    border-bottom: 1px solid var(--line) !important;
                }

                .receipt-inner td {
                    padding: 10px 8px !important;
                    border-bottom: 1px solid var(--line) !important;
                    vertical-align: top;
                }

                .receipt-inner tbody tr:last-child td {
                    border-bottom: 0 !important;
                }

                .receipt-inner strong {
                    color: var(--ink);
                    font-weight: 800;
                }

                .receipt-footer {
                    padding: 12px 24px 18px;
                    background: var(--paper);
                    border-top: 1px solid var(--line);
                    text-align: center;
                    color: var(--muted);
                    font-size: 10.5px;
                }

                .print-actions {
                    margin-top: 14px;
                    display: flex;
                    justify-content: center;
                    gap: 10px;
                }

                .print-actions button {
                    border: 0;
                    border-radius: 8px;
                    padding: 10px 16px;
                    font: inherit;
                    font-weight: 700;
                    cursor: pointer;
                }

                .print-actions .primary {
                    background: var(--brand);
                    color: white;
                }

                .print-actions .secondary {
                    background: white;
                    color: var(--brand);
                    border: 1px solid var(--line);
                }

                @page {
                    size: 80mm auto;
                    margin: 6mm;
                }

                @media print {
                    body {
                        background: white;
                    }

                    .print-page {
                        min-height: 0;
                        padding: 0;
                        display: block;
                    }

                    .receipt {
                        width: 100%;
                        border: 0;
                        border-radius: 0;
                        box-shadow: none;
                    }

                    .receipt-inner {
                        padding: 0;
                    }

                    .receipt-top,
                    .receipt-footer,
                    .print-actions {
                        display: none;
                    }
                }
            </style>
        </head>
        <body>
            <div class="print-page">
                <div>
                    <article class="receipt">
                        <div class="receipt-top"></div>
                        <div class="receipt-inner">${content}</div>
                        <div class="receipt-footer">
                            Generated by Grandige Angadi POS. Use Print -> Save as PDF to store this bill.
                        </div>
                    </article>
                    <div class="print-actions">
                        <button class="primary" onclick="window.print()">Print / Save PDF</button>
                        <button class="secondary" onclick="window.close()">Close</button>
                    </div>
                </div>
            </div>
        </body>
        </html>
    `;
}

function printInvoice() {
    const content = document.getElementById('invoiceBody').innerHTML;
    const printWin = window.open('', '_blank', 'width=520,height=720');
    printWin.document.write(buildInvoicePrintDocument(content));
    printWin.document.close();
    printWin.focus();
    setTimeout(() => printWin.print(), 500);
}

function debounce(fn, delay) {
    let timer;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}

const DENOMINATIONS = [200, 100, 50, 20, 10, 5, 2, 1];

function getChangeAmount() {
    const totalAmount = cart.reduce((s, i) => s + i.total, 0) - parseFloat(document.getElementById('discountInput')?.value || 0);
    const paid = parseFloat(document.getElementById('paidAmount')?.value || 0);
    return Math.max(0, paid - totalAmount);
}

function autoFillDenominations() {
    let remaining = Math.round(getChangeAmount());
    DENOMINATIONS.forEach((d) => {
        const count = Math.floor(remaining / d);
        remaining -= count * d;
        const input = document.querySelector(`.denom-input[data-denom="${d}"]`);
        if (input) input.value = count;
    });
    updateDenomTotal();
}

function clearDenominations() {
    document.querySelectorAll('.denom-input').forEach((el) => { el.value = 0; });
    const totalEl = document.getElementById('denomTotal');
    const statusEl = document.getElementById('denomStatus');
    if (totalEl) totalEl.textContent = 'Rs.0.00';
    if (statusEl) statusEl.textContent = '';
}

function updateDenomTotal() {
    let counted = 0;
    document.querySelectorAll('.denom-input').forEach((el) => {
        counted += (parseInt(el.dataset.denom, 10) || 0) * (parseInt(el.value, 10) || 0);
    });
    const totalEl = document.getElementById('denomTotal');
    const statusEl = document.getElementById('denomStatus');
    if (totalEl) totalEl.textContent = formatCurrency(counted);
    const change = Math.round(getChangeAmount());
    if (!statusEl) return;
    if (counted === change) {
        statusEl.textContent = 'Exact';
        statusEl.style.color = '#16a34a';
    } else if (counted > change) {
        statusEl.textContent = `Over by Rs.${counted - change}`;
        statusEl.style.color = 'var(--danger)';
    } else {
        statusEl.textContent = `Short by Rs.${change - counted}`;
        statusEl.style.color = '#d97706';
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    if (!document.getElementById('productGrid')) return;

    await OfflineBilling.init();
    await restoreCartDraft();
    await loadBillingProducts();
    await trySyncPendingSales();

    document.getElementById('billingSearch')?.addEventListener('input', debounce((e) => {
        loadBillingProducts(e.target.value);
    }, 400));

    document.getElementById('discountInput')?.addEventListener('input', () => {
        renderCart();
        updateChangeDisplay();
    });

    document.getElementById('paidAmount')?.addEventListener('input', updateChangeDisplay);

    window.addEventListener('online', async () => {
        await trySyncPendingSales();
        await loadBillingProducts(document.getElementById('billingSearch')?.value || '');
    });
    window.addEventListener('offline', updateSyncStatus);
    await updateSyncStatus();
});

function updateChangeDisplay() {
    const totalAmount = cart.reduce((s, i) => s + i.total, 0) - parseFloat(document.getElementById('discountInput')?.value || 0);
    const paid = parseFloat(document.getElementById('paidAmount')?.value || 0);
    const change = Math.max(0, paid - totalAmount);
    const changeEl = document.getElementById('changeAmount');
    if (changeEl) changeEl.textContent = formatCurrency(change);
    const denomSection = document.getElementById('denomSection');
    if (denomSection) {
        if (change > 0) {
            denomSection.style.display = 'block';
            autoFillDenominations();
        } else {
            denomSection.style.display = 'none';
            clearDenominations();
        }
    }
    persistCartDraft();
}

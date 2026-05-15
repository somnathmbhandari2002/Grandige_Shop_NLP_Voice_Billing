const branchToken = localStorage.getItem('branch_token') || '';
const branchId = localStorage.getItem('branch_id') || '';
const branchName = localStorage.getItem('branch_name') || 'Branch';
const branchNameKn = localStorage.getItem('branch_name_kn') || '';
const BRANCH_CART_DRAFT_KEY = `branch-billing-cart:${branchId}`;

let branchProducts = [];
let cart = [];

async function bApi(endpoint, method = 'GET', body = null) {
    const opts = {
        method,
        headers: {
            'Content-Type': 'application/json',
            'X-Branch-Token': branchToken,
        },
    };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(endpoint, opts);
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(err.detail || 'Something went wrong', 'error');
        throw new Error(err.detail || 'error');
    }
    return res.json();
}

function showToast(message, type = 'success') {
    let c = document.querySelector('.toast-container');
    if (!c) {
        c = document.createElement('div');
        c.className = 'toast-container';
        document.body.appendChild(c);
    }
    const t = document.createElement('div');
    t.className = `toast toast-${type}`;
    t.textContent = message;
    c.appendChild(t);
    setTimeout(() => t.remove(), 3500);
}

function fc(n) {
    return 'Rs.' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fdt(s) {
    return new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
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
    refreshCartItemTotals(item);
}

function syncCartItemsWithProducts() {
    if (!cart.length || !branchProducts.length) return;
    const productsById = new Map(branchProducts.map((product) => [product.product_id, product]));
    cart.forEach((item) => {
        applyProductTaxToCartItem(item, productsById.get(item.product_id));
    });
    renderCart();
}

async function updateSyncStatus() {
    const statusEl = document.getElementById('syncStatusBranch');
    if (!statusEl || !window.OfflineBilling) return;
    const pending = await OfflineBilling.getPendingCounts();
    if (!navigator.onLine) {
        statusEl.className = 'badge badge-warning';
        statusEl.textContent = `Offline - ${pending.branch_sales} pending`;
        return;
    }
    if (pending.branch_sales > 0) {
        statusEl.className = 'badge badge-info';
        statusEl.textContent = `Online - syncing ${pending.branch_sales}`;
        return;
    }
    statusEl.className = 'badge badge-success';
    statusEl.textContent = 'Online - synced';
}

async function syncPendingBranchSales() {
    if (!navigator.onLine) {
        await updateSyncStatus();
        return [];
    }
    await updateSyncStatus();
    try {
        const results = await OfflineBilling.syncBranchSales();
        if (results.length) showToast(`${results.length} pending branch sale(s) synced`, 'success');
        return results;
    } catch (error) {
        showToast('Branch sales will retry sync automatically', 'warning');
        return [];
    } finally {
        await updateSyncStatus();
    }
}

function switchTab(name) {
    document.querySelectorAll('.bd-tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.bd-tab').forEach((t) => t.classList.remove('active'));
    document.querySelector(`.bd-tab-btn[data-tab="${name}"]`).classList.add('active');
    document.getElementById('tab-' + name).classList.add('active');
    if (name === 'billing') loadBillingProducts();
    if (name === 'sales') loadTodaySales();
    if (name === 'stock') loadStock();
}

async function loadBillingProducts(search = '') {
    try {
        if (navigator.onLine) {
            const all = await bApi(`/api/branch-ops/inventory/${branchId}`);
            await OfflineBilling.cacheBranchInventory(branchId, all);
            branchProducts = search
                ? all.filter((p) => p.product_name.toLowerCase().includes(search.toLowerCase()))
                : all;
        } else {
            const all = await OfflineBilling.getBranchInventory(branchId);
            branchProducts = search
                ? all.filter((p) => p.product_name.toLowerCase().includes(search.toLowerCase()))
                : all;
        }
        renderProductGrid();
        syncCartItemsWithProducts();
    } catch (e) {
        const all = await OfflineBilling.getBranchInventory(branchId);
        branchProducts = search
            ? all.filter((p) => p.product_name.toLowerCase().includes(search.toLowerCase()))
            : all;
        renderProductGrid();
        syncCartItemsWithProducts();
    }
    updateVoiceContext();
}

function updateVoiceContext() {
    if (!window.VoiceInput) return;
    VoiceInput.setContext({
        products: branchProducts.map((p) => ({
            id: p.product_id,
            name: p.product_name,
            category: p.category || '',
        })),
    });
}

function renderProductGrid() {
    const grid = document.getElementById('bdProductGrid');
    if (!grid) return;
    if (!branchProducts.length) {
        grid.innerHTML = '<div class="empty-state"><h3>No products in cached inventory</h3></div>';
        return;
    }
    grid.innerHTML = branchProducts.map((p) => {
        const low = p.quantity <= 5;
        const oos = p.quantity <= 0;
        const dis = oos ? 'style="opacity:0.45;pointer-events:none;"' : '';
        return `<div class="product-tile" onclick="addToCart('${p.product_id}')" ${dis}>
            <h4 title="${p.product_name}">${p.product_name}</h4>
            <div class="price">${fc(p.selling_price)}</div>
            <div class="stock ${low ? 'low' : ''}">
                Stock: ${p.quantity}${oos ? ' (Out)' : low ? ' low' : ''}
            </div>
        </div>`;
    }).join('');
}

async function persistCartDraft() {
    await OfflineBilling.saveCartDraft(BRANCH_CART_DRAFT_KEY, {
        cart,
        customerName: document.getElementById('bdCustomerName')?.value || 'Walk-in Customer',
        customerPhone: document.getElementById('bdCustomerPhone')?.value || '',
        payment: document.getElementById('bdPayment')?.value || 'cash',
        discount: document.getElementById('bdDiscount')?.value || '0',
        paid: document.getElementById('bdPaid')?.value || '',
    });
}

async function restoreCartDraft() {
    const draft = await OfflineBilling.loadCartDraft(BRANCH_CART_DRAFT_KEY);
    if (!draft) return;
    cart = draft.cart || [];
    document.getElementById('bdCustomerName').value = draft.customerName || 'Walk-in Customer';
    document.getElementById('bdCustomerPhone').value = draft.customerPhone || '';
    document.getElementById('bdPayment').value = draft.payment || 'cash';
    document.getElementById('bdDiscount').value = draft.discount || '0';
    document.getElementById('bdPaid').value = draft.paid || '';
    renderCart();
}

function addToCart(productId) {
    const p = branchProducts.find((x) => x.product_id === productId);
    if (!p || p.quantity <= 0) return;
    const existing = cart.find((c) => c.product_id === productId);
    if (existing) {
        applyProductTaxToCartItem(existing, p);
        if (existing.quantity + 1 > p.quantity) {
            showToast(`Stock limit: ${p.quantity}`, 'warning');
            return;
        }
        existing.quantity++;
        refreshCartItemTotals(existing);
    } else {
        const gstLine = calculateGstLine(p.selling_price, 1, p.gst_percent);
        cart.push({
            product_id: p.product_id,
            product_name: p.product_name,
            price: p.selling_price,
            gst_number: p.gst_number || '',
            gst_percent: Number(p.gst_percent || 0),
            quantity: 1,
            taxable_amount: gstLine.taxable_amount,
            gst_amount: gstLine.gst_amount,
            total: gstLine.total,
            max_qty: p.quantity,
        });
    }
    renderCart();
    showToast(`${p.product_name} added to cart`, 'info');
}

function updateCartQty(productId, delta) {
    const item = cart.find((c) => c.product_id === productId);
    if (!item) return;
    const newQty = item.quantity + delta;
    if (newQty <= 0) { removeFromCart(productId); return; }
    if (newQty > item.max_qty) { showToast(`Stock limit: ${item.max_qty}`, 'warning'); return; }
    item.quantity = newQty;
    refreshCartItemTotals(item);
    renderCart();
}

function removeFromCart(productId) {
    cart = cart.filter((c) => c.product_id !== productId);
    renderCart();
}

function renderCart() {
    const container = document.getElementById('bdCartItems');
    const summary = document.getElementById('bdCartSummary');
    if (!container) return;

    if (!cart.length) {
        container.innerHTML = `<div class="empty-state" style="padding:20px"><p>Cart is empty</p></div>`;
        summary.innerHTML = '';
        persistCartDraft();
        return;
    }

    container.innerHTML = cart.map((item) => `
        <div class="cart-item">
            <div class="cart-item-info">
                <h4>${item.product_name}</h4>
                <p>${fc(item.price)} x ${item.quantity}${item.gst_percent ? ` + GST ${item.gst_percent}%` : ''}</p>
            </div>
            <div class="cart-item-qty">
                <button class="qty-btn" onclick="updateCartQty('${item.product_id}',-1)">-</button>
                <span style="font-weight:700;min-width:28px;text-align:center;">${item.quantity}</span>
                <button class="qty-btn" onclick="updateCartQty('${item.product_id}',1)">+</button>
            </div>
            <div class="cart-item-price">${fc(item.total)}</div>
            <button onclick="removeFromCart('${item.product_id}')" style="background:none;border:none;color:var(--danger);cursor:pointer;font-size:1.2rem;">x</button>
        </div>`).join('');

    const subtotal = cart.reduce((s, i) => s + i.total, 0);
    const taxableSubtotal = cart.reduce((s, i) => s + (i.taxable_amount || i.price * i.quantity), 0);
    const gstTotal = cart.reduce((s, i) => s + (i.gst_amount || 0), 0);
    const discount = parseFloat(document.getElementById('bdDiscount')?.value || 0);
    const grand = Math.max(0, subtotal - discount);

    summary.innerHTML = `<div class="cart-summary">
        <div class="summary-row"><span>Taxable (${cart.length} items)</span><span>${fc(taxableSubtotal)}</span></div>
        <div class="summary-row"><span>GST</span><span>${fc(gstTotal)}</span></div>
        <div class="summary-row"><span>Discount</span><span>- ${fc(discount)}</span></div>
        <div class="summary-row total"><span>Total</span><span>${fc(grand)}</span></div>
    </div>`;
    persistCartDraft();
}

async function completeBranchSale() {
    if (!cart.length) { showToast('Cart is empty', 'error'); return; }

    const subtotal = cart.reduce((s, i) => s + i.total, 0);
    const discount = parseFloat(document.getElementById('bdDiscount')?.value || 0);
    if (discount >= subtotal) {
        showToast('Discount must be less than subtotal', 'error');
        return;
    }

    const totalAmount = subtotal - discount;
    const paidAmount = parseFloat(document.getElementById('bdPaid')?.value || totalAmount);
    if (paidAmount < totalAmount) {
        showToast('Paid amount cannot be less than total', 'error');
        return;
    }

    const queuedSale = await OfflineBilling.queueBranchSale({
        branch_id: branchId,
        items: cart.map((i) => ({
            product_id: i.product_id,
            product_name: i.product_name,
            quantity: i.quantity,
            price: i.price,
            cost_price: 0,
            taxable_amount: i.taxable_amount,
            gst_number: i.gst_number,
            gst_percent: i.gst_percent,
            gst_amount: i.gst_amount,
            total: i.total,
        })),
        customer_name: document.getElementById('bdCustomerName')?.value || 'Walk-in Customer',
        customer_phone: document.getElementById('bdCustomerPhone')?.value || '',
        payment_method: document.getElementById('bdPayment')?.value || 'cash',
        discount,
        total_amount: totalAmount,
        paid_amount: paidAmount,
    });

    showBranchInvoice({
        ...queuedSale,
        invoice_number: queuedSale.client_invoice_number,
        created_at: queuedSale.client_created_at,
        change_amount: Math.max(0, paidAmount - totalAmount),
    });

    cart = [];
    renderCart();
    await OfflineBilling.clearCartDraft(BRANCH_CART_DRAFT_KEY);
    document.getElementById('bdCustomerName').value = 'Walk-in Customer';
    document.getElementById('bdCustomerPhone').value = '';
    document.getElementById('bdDiscount').value = '0';
    document.getElementById('bdPaid').value = '';
    document.getElementById('bdChange').textContent = fc(0);

    if (navigator.onLine) {
        const synced = await syncPendingBranchSales();
        const matched = synced.find((item) => item.sale_uuid === queuedSale.sale_uuid);
        if (matched) {
            showToast(`Sale synced as ${matched.invoice_number}`, 'success');
        } else {
            showToast('Sale queued locally and will sync shortly', 'warning');
        }
    } else {
        showToast('Sale saved offline and queued for sync', 'warning');
    }

    await loadBillingProducts(document.getElementById('bdSearch')?.value || '');
    await loadTodaySales();
}

function showBranchInvoice(saleData) {
    const modal = document.getElementById('bdInvoiceModal');
    if (!modal) return;
    const changeAmt = Math.max(0, saleData.paid_amount - saleData.total_amount);
    const taxableSubtotal = saleData.items.reduce((sum, item) => sum + (item.taxable_amount || item.price * item.quantity), 0);
    const gstTotal = saleData.items.reduce((sum, item) => sum + (item.gst_amount || 0), 0);
    document.getElementById('bdInvoiceBody').innerHTML = `
        <div style="text-align:center;margin-bottom:16px">
            <h2 style="font-family:'Noto Sans Kannada',sans-serif;color:#1a6b3a">${branchNameKn || branchName}</h2>
            <p style="color:var(--text-muted);font-size:0.8rem">${branchName}</p>
            <hr style="margin:10px 0;border-color:var(--border)">
        </div>
        <div style="display:flex;justify-content:space-between;font-size:0.82rem;margin-bottom:12px">
            <div>
                <strong>Invoice:</strong> ${saleData.invoice_number || saleData.client_invoice_number}<br>
                <strong>Customer:</strong> ${saleData.customer_name}
            </div>
            <div style="text-align:right">
                <strong>Date:</strong> ${fdt(saleData.created_at)}<br>
                <strong>Payment:</strong> ${saleData.payment_method.toUpperCase()}
            </div>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:0.82rem;margin-bottom:12px">
            <thead><tr style="border-bottom:2px solid var(--border)">
                <th style="text-align:left;padding:6px 4px">Item</th>
                <th style="text-align:center;padding:6px 4px">Qty</th>
                <th style="text-align:right;padding:6px 4px">Price</th>
                <th style="text-align:right;padding:6px 4px">GST</th>
                <th style="text-align:right;padding:6px 4px">Total</th>
            </tr></thead>
            <tbody>
                ${saleData.items.map((i) => `<tr style="border-bottom:1px solid var(--border)">
                    <td style="padding:6px 4px">${i.product_name}</td>
                    <td style="text-align:center;padding:6px 4px">${i.quantity}</td>
                    <td style="text-align:right;padding:6px 4px">${fc(i.price)}</td>
                    <td style="text-align:right;padding:6px 4px">${i.gst_percent || 0}%<br><small>${fc(i.gst_amount || 0)}</small>${i.gst_number ? `<br><small>${i.gst_number}</small>` : ''}</td>
                    <td style="text-align:right;padding:6px 4px">${fc(i.total)}</td>
                </tr>`).join('')}
            </tbody>
        </table>
        <div style="border-top:2px solid var(--border);padding-top:10px">
            ${gstTotal > 0 ? `<div style="display:flex;justify-content:space-between;font-size:0.85rem"><span>Taxable Amount</span><span>${fc(taxableSubtotal)}</span></div>
            <div style="display:flex;justify-content:space-between;font-size:0.85rem"><span>GST Total</span><span>${fc(gstTotal)}</span></div>` : ''}
            ${saleData.discount > 0 ? `<div style="display:flex;justify-content:space-between;font-size:0.85rem;color:var(--accent)"><span>Discount</span><span>- ${fc(saleData.discount)}</span></div>` : ''}
            <div style="display:flex;justify-content:space-between;font-size:1.15rem;font-weight:700;color:#1a6b3a;margin-top:6px;padding-top:6px;border-top:2px solid #1a6b3a">
                <span>Total</span><span>${fc(saleData.total_amount)}</span>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:0.85rem;margin-top:6px">
                <span>Paid</span><span>${fc(saleData.paid_amount)}</span>
            </div>
            ${changeAmt > 0 ? `<div style="display:flex;justify-content:space-between;font-size:0.85rem;color:var(--accent)"><span>Change</span><span>${fc(changeAmt)}</span></div>` : ''}
        </div>
        <p style="text-align:center;margin-top:20px;font-size:0.78rem;color:var(--text-muted)">Ref: ${saleData.sale_uuid}</p>
    `;
    modal.classList.add('active');
}

function closeBdInvoice() {
    const modal = document.getElementById('bdInvoiceModal');
    if (modal) modal.classList.remove('active');
}

function buildBranchInvoicePrintDocument(content, title = 'Branch Invoice') {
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
                    --ink: #142318;
                    --muted: #687468;
                    --line: #d9eadb;
                    --brand: #1a6b3a;
                    --brand-dark: #0f4023;
                    --paper: #f3fbf4;
                    --soft: #eaf7ec;
                }

                * {
                    box-sizing: border-box;
                    print-color-adjust: exact;
                    -webkit-print-color-adjust: exact;
                }

                body {
                    margin: 0;
                    min-height: 100vh;
                    background: #e7efe8;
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
                    box-shadow: 0 18px 50px rgba(15, 64, 35, 0.18);
                    overflow: hidden;
                }

                .receipt-top {
                    height: 10px;
                    background: linear-gradient(90deg, var(--brand-dark), var(--brand), #60a56f);
                }

                .receipt-inner {
                    padding: 22px 24px 18px;
                }

                .receipt-inner h2 {
                    margin: 0 0 4px !important;
                    font-size: 25px !important;
                    line-height: 1.15 !important;
                    color: var(--brand) !important;
                    letter-spacing: 0 !important;
                }

                .receipt-inner p {
                    margin: 2px 0;
                }

                .receipt-inner hr {
                    border: 0 !important;
                    border-top: 1px dashed #afc9b4 !important;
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
                    color: #1f5c35 !important;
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
                            Generated by Grandige Angadi Branch POS. Use Print -> Save as PDF to store this bill.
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

function printBdInvoice() {
    const content = document.getElementById('bdInvoiceBody').innerHTML;
    const w = window.open('', '_blank', 'width=520,height=720');
    w.document.write(buildBranchInvoicePrintDocument(content));
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 500);
}

function updateChangeDisplay() {
    const subtotal = cart.reduce((s, i) => s + i.total, 0);
    const discount = parseFloat(document.getElementById('bdDiscount')?.value || 0);
    const total = Math.max(0, subtotal - discount);
    const paid = parseFloat(document.getElementById('bdPaid')?.value || 0);
    const change = Math.max(0, paid - total);
    const el = document.getElementById('bdChange');
    if (el) el.textContent = fc(change);
    renderCart();
}

async function loadTodaySales() {
    const tbody = document.getElementById('bdSalesBody');
    if (!tbody) return;
    if (!navigator.onLine) {
        tbody.innerHTML = '<tr><td colspan="6"><div class="empty-state"><p>Sales history refresh needs internet.</p></div></td></tr>';
        return;
    }
    tbody.innerHTML = '<tr><td colspan="6"><div class="loading"><div class="spinner"></div></div></td></tr>';
    try {
        const sales = await bApi(`/api/branch-ops/sales/${branchId}`);
        if (!sales.length) {
            tbody.innerHTML = '<tr><td colspan="6"><div class="empty-state"><p>No sales yet</p></div></td></tr>';
            return;
        }
        tbody.innerHTML = sales.map((s) => `<tr>
            <td><strong>${s.invoice_number}</strong></td>
            <td>${s.customer_name}</td>
            <td>${(s.items || []).length} item(s)</td>
            <td><strong>${fc(s.total_amount)}</strong></td>
            <td><span class="badge">${s.payment_method.toUpperCase()}</span></td>
            <td>${fdt(s.created_at)}</td>
        </tr>`).join('');
    } catch (e) {}
}

async function loadStock() {
    const tbody = document.getElementById('bdStockBody');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="5"><div class="loading"><div class="spinner"></div></div></td></tr>';
    const items = navigator.onLine
        ? await bApi(`/api/branch-ops/inventory/${branchId}`).catch(async () => OfflineBilling.getBranchInventory(branchId))
        : await OfflineBilling.getBranchInventory(branchId);
    if (!items.length) {
        tbody.innerHTML = '<tr><td colspan="5"><div class="empty-state"><p>No stock</p></div></td></tr>';
        return;
    }
    tbody.innerHTML = items.map((i) => {
        const low = i.quantity <= 5;
        return `<tr>
            <td><strong>${i.product_name}</strong></td>
            <td style="text-align:center;font-weight:700;color:${i.quantity <= 0 ? 'var(--danger)' : low ? '#d97706' : 'var(--text)'}">
                ${i.quantity} ${low && i.quantity > 0 ? 'low' : ''} ${i.quantity <= 0 ? '(Out)' : ''}
            </td>
            <td>${fc(i.selling_price)}</td>
            <td><span class="badge" style="background:#dcfce7;color:#16a34a">${i.total_sold || 0}</span></td>
            <td><strong>${fc(i.inventory_value)}</strong></td>
        </tr>`;
    }).join('');
}

async function branchLogout() {
    try { await bApi('/api/auth/logout?token=' + branchToken, 'POST'); } catch (e) {}
    localStorage.removeItem('branch_token');
    localStorage.removeItem('branch_id');
    localStorage.removeItem('branch_name');
    localStorage.removeItem('branch_name_kn');
    window.location.href = '/branch-portal';
}

document.addEventListener('DOMContentLoaded', async () => {
    if (!branchToken || !branchId) {
        window.location.href = '/branch-portal';
        return;
    }
    try {
        const v = await fetch('/api/auth/verify?token=' + branchToken).then((r) => r.json());
        if (!v.valid || v.role !== 'branch') throw new Error('not branch');
    } catch (e) {
        localStorage.removeItem('branch_token');
        window.location.href = '/branch-portal';
        return;
    }

    await OfflineBilling.init();
    await restoreCartDraft();
    await syncPendingBranchSales();

    document.querySelectorAll('.bd-branch-name').forEach((el) => {
        el.textContent = branchNameKn ? `${branchNameKn} (${branchName})` : branchName;
    });

    document.getElementById('bdDiscount')?.addEventListener('input', updateChangeDisplay);
    document.getElementById('bdPaid')?.addEventListener('input', updateChangeDisplay);
    attachVoiceToForm(document.getElementById('tab-billing'));

    let searchTimer;
    document.getElementById('bdSearch')?.addEventListener('input', (e) => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => loadBillingProducts(e.target.value), 350);
    });

    window.addEventListener('online', async () => {
        await syncPendingBranchSales();
        await loadBillingProducts(document.getElementById('bdSearch')?.value || '');
        await loadStock();
    });
    window.addEventListener('offline', updateSyncStatus);
    await updateSyncStatus();

    switchTab('billing');
});

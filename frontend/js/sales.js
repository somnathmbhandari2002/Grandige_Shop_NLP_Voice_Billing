// Shop config (same as billing.js)
const SHOP_CONFIG = {
    name: 'ಗ್ರಂದಿಗೆ ಅಂಗಡಿ',
    nameEn: 'Grandige Angadi',
    phone: '9449776092',
    tagline: 'Bookstore & Stationery',
};

// Cache customer purchase counts
let customerHistoryCache = {};

async function loadSales() {
    const container = document.getElementById('salesTableBody');
    if (!container) return;

    container.innerHTML = '<tr><td colspan="8"><div class="loading"><div class="spinner"></div></div></td></tr>';

    try {
        const dateFrom = document.getElementById('dateFrom')?.value || '';
        const dateTo = document.getElementById('dateTo')?.value || '';
        let url = '/api/sales/?';
        if (dateFrom) url += `date_from=${dateFrom}&`;
        if (dateTo) url += `date_to=${dateTo}&`;

        const sales = await apiCall(url);

        // Fetch customer history for all unique phone numbers
        const phones = [...new Set(sales.filter(s => s.customer_phone).map(s => s.customer_phone))];
        await Promise.all(phones.map(async (phone) => {
            try {
                customerHistoryCache[phone] = await apiCall(`/api/sales/customer-history/${phone}`);
            } catch (e) { /* ignore */ }
        }));

        renderSales(sales);
    } catch (e) {
        container.innerHTML = '<tr><td colspan="8"><div class="empty-state"><h3>Failed to load sales</h3></div></td></tr>';
    }
}

function renderSales(sales) {
    const container = document.getElementById('salesTableBody');
    if (!container) return;

    if (sales.length === 0) {
        container.innerHTML = `
            <tr><td colspan="8">
                <div class="empty-state">
                    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
                    <h3>ಯಾವುದೇ ಮಾರಾಟವಿಲ್ಲ</h3>
                    <p>No sales records found</p>
                </div>
            </td></tr>`;
        return;
    }

    // Stats
    const totalRevenue = sales.reduce((s, sale) => s + sale.total_amount, 0);
    const totalItems = sales.reduce((s, sale) => s + sale.items.reduce((si, item) => si + item.quantity, 0), 0);
    const statsEl = document.getElementById('salesStats');
    if (statsEl) {
        statsEl.innerHTML = `
            <span class="badge badge-info" style="font-size:0.85rem;padding:6px 14px">
                Total Sales: ${sales.length}
            </span>
            <span class="badge badge-success" style="font-size:0.85rem;padding:6px 14px">
                Revenue: ${formatCurrency(totalRevenue)}
            </span>
            <span class="badge badge-warning" style="font-size:0.85rem;padding:6px 14px">
                Items Sold: ${totalItems}
            </span>
        `;
    }

    container.innerHTML = sales.map(sale => {
        // Customer info with purchase count
        const history = customerHistoryCache[sale.customer_phone];
        const purchaseCount = history ? history.purchase_count : 0;
        const customerDisplay = sale.customer_phone
            ? `${sale.customer_name}<br><small style="color:var(--text-muted)">${sale.customer_phone}</small>
               ${purchaseCount > 0 ? `<br><span class="badge badge-success" style="font-size:0.7rem;padding:2px 6px">${purchaseCount} purchase${purchaseCount > 1 ? 's' : ''}</span>` : ''}`
            : sale.customer_name;

        // Bill sent status & button
        let billStatusHtml;
        if (!sale.customer_phone) {
            billStatusHtml = `
                <div id="phoneEntry-${sale.id}" style="display:flex;gap:4px;align-items:center">
                    <input type="tel" id="phoneInput-${sale.id}" class="form-control" placeholder="Phone no." maxlength="10" pattern="[0-9]{10}" style="width:110px;font-size:0.75rem;padding:4px 8px;height:30px">
                    <button class="btn btn-sm btn-primary" onclick="saveCustomerPhone('${sale.id}')" style="font-size:0.7rem;padding:4px 8px;white-space:nowrap;height:30px">Save</button>
                </div>`;
        } else if (sale.bill_sent) {
            billStatusHtml = `<span class="badge badge-success" style="font-size:0.75rem;padding:4px 8px">✅ ಕಳಿಸಲಾಗಿದೆ (Sent)</span>`;
        } else {
            billStatusHtml = `<button class="btn btn-sm btn-success" id="sendBillBtn-${sale.id}" onclick="sendBillFromHistory('${sale.id}')" style="font-size:0.75rem;white-space:nowrap">
                <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                Send Bill</button>`;
        }

        return `
        <tr>
            <td><strong>${sale.invoice_number}</strong></td>
            <td>${formatDateTime(sale.created_at)}</td>
            <td>${customerDisplay}</td>
            <td>${sale.items.length} item(s)</td>
            <td><span class="badge badge-info">${sale.payment_method.toUpperCase()}</span></td>
            <td><strong>${formatCurrency(sale.total_amount)}</strong></td>
            <td>${billStatusHtml}</td>
            <td>
                <button class="btn btn-sm btn-outline" onclick="viewSaleDetail('${sale.id}')">View</button>
            </td>
        </tr>`;
    }).join('');
}

async function viewSaleDetail(saleId) {
    try {
        const sale = await apiCall(`/api/sales/${saleId}`);
        const modal = document.getElementById('saleDetailModal');
        const body = document.getElementById('saleDetailBody');

        body.innerHTML = `
            <div style="margin-bottom:16px">
                <div style="display:flex;justify-content:space-between;margin-bottom:12px">
                    <div>
                        <strong>Invoice:</strong> ${sale.invoice_number}<br>
                        <strong>Customer:</strong> ${sale.customer_name}
                        ${sale.customer_phone ? `<br><strong>Phone:</strong> ${sale.customer_phone}` : ''}
                    </div>
                    <div style="text-align:right">
                        <strong>Date:</strong> ${formatDateTime(sale.created_at)}<br>
                        <strong>Payment:</strong> ${sale.payment_method.toUpperCase()}
                    </div>
                </div>
            </div>
            <table style="width:100%;border-collapse:collapse;font-size:0.85rem">
                <thead>
                    <tr style="border-bottom:2px solid var(--border)">
                        <th style="text-align:left;padding:8px">Item</th>
                        <th style="text-align:center;padding:8px">Qty</th>
                        <th style="text-align:right;padding:8px">Price</th>
                        <th style="text-align:right;padding:8px">Total</th>
                    </tr>
                </thead>
                <tbody>
                    ${sale.items.map(item => `
                        <tr style="border-bottom:1px solid var(--border)">
                            <td style="padding:8px">${item.product_name}</td>
                            <td style="text-align:center;padding:8px">${item.quantity}</td>
                            <td style="text-align:right;padding:8px">${formatCurrency(item.price)}</td>
                            <td style="text-align:right;padding:8px">${formatCurrency(item.total)}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
            <div style="margin-top:16px;border-top:2px solid var(--border);padding-top:12px">
                ${sale.discount > 0 ? `<div style="display:flex;justify-content:space-between"><span>Discount</span><span>- ${formatCurrency(sale.discount)}</span></div>` : ''}
                <div style="display:flex;justify-content:space-between;font-size:1.1rem;font-weight:700;color:var(--primary);margin-top:8px">
                    <span>Total</span><span>${formatCurrency(sale.total_amount)}</span>
                </div>
                <div style="display:flex;justify-content:space-between;margin-top:4px;font-size:0.85rem">
                    <span>Paid</span><span>${formatCurrency(sale.paid_amount)}</span>
                </div>
                ${sale.change_amount > 0 ? `<div style="display:flex;justify-content:space-between;font-size:0.85rem;color:var(--accent)">
                    <span>Change</span><span>${formatCurrency(sale.change_amount)}</span>
                </div>` : ''}
            </div>
        `;

        modal.classList.add('active');
    } catch (e) {
        // handled
    }
}

function closeSaleDetailModal() {
    document.getElementById('saleDetailModal')?.classList.remove('active');
}

// Build WhatsApp message URL for a sale
function buildSaleWhatsAppUrl(sale) {
    let phone = sale.customer_phone.replace(/\D/g, '');
    if (phone.length === 10) phone = '91' + phone;

    const items = sale.items.map(i => `  ${i.product_name} × ${i.quantity} = ₹${i.total.toFixed(2)}`).join('\n');
    const msg = `🧾 *${SHOP_CONFIG.name} - Invoice*\n` +
        `📞 Shop: ${SHOP_CONFIG.phone}\n` +
        `━━━━━━━━━━━━━━━━\n` +
        `📋 Invoice: ${sale.invoice_number}\n` +
        `👤 Customer: ${sale.customer_name}\n` +
        `📅 Date: ${new Date(sale.created_at).toLocaleString('en-IN')}\n` +
        `💳 Payment: ${sale.payment_method.toUpperCase()}\n` +
        `━━━━━━━━━━━━━━━━\n` +
        `📦 *Items:*\n${items}\n` +
        `━━━━━━━━━━━━━━━━\n` +
        (sale.discount > 0 ? `🏷️ Discount: -₹${sale.discount.toFixed(2)}\n` : '') +
        `💰 *Total: ₹${sale.total_amount.toFixed(2)}*\n` +
        `✅ Paid: ₹${sale.paid_amount.toFixed(2)}\n` +
        (sale.change_amount > 0 ? `🔄 Change: ₹${sale.change_amount.toFixed(2)}\n` : '') +
        `━━━━━━━━━━━━━━━━\n` +
        `ಧನ್ಯವಾದಗಳು! Thank you! 🙏\n` +
        `${SHOP_CONFIG.nameEn} - ${SHOP_CONFIG.tagline}`;

    return `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(msg)}`;
}

// Save customer phone for an existing sale
async function saveCustomerPhone(saleId) {
    const input = document.getElementById(`phoneInput-${saleId}`);
    const phone = input?.value?.trim();

    if (!phone || !/^\d{10}$/.test(phone)) {
        showToast('ದಯವಿಟ್ಟು 10 ಅಂಕಿಗಳ ಫೋನ್ ನಂಬರ್ ನಮೂದಿಸಿ (Enter valid 10-digit phone number)', 'warning');
        input?.focus();
        return;
    }

    try {
        await apiCall(`/api/sales/${saleId}/customer-phone?phone=${encodeURIComponent(phone)}`, 'PATCH');
        showToast(`✅ Phone saved: ${phone}`, 'success');
        // Reload the table to show updated data with Send Bill button
        loadSales();
    } catch (e) {
        showToast('Failed to save phone number', 'error');
    }
}

// Send bill from sales history — opens WhatsApp and marks as sent
async function sendBillFromHistory(saleId) {
    const btn = document.getElementById(`sendBillBtn-${saleId}`);

    try {
        // Fetch full sale details
        const sale = await apiCall(`/api/sales/${saleId}`);
        if (!sale.customer_phone) {
            showToast('No phone number for this sale', 'error');
            return;
        }

        // Open WhatsApp (user click context, so use <a> trick)
        const url = buildSaleWhatsAppUrl(sale);
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        // Mark bill as sent in backend
        await apiCall(`/api/sales/${saleId}/bill-sent`, 'PATCH');

        // Update the button to show "Sent"
        if (btn) {
            btn.outerHTML = `<span class="badge badge-success" style="font-size:0.75rem;padding:4px 8px">✅ ಕಳಿಸಲಾಗಿದೆ (Sent)</span>`;
        }

        showToast(`WhatsApp ಗೆ ಬಿಲ್ ಕಳಿಸಲಾಗಿದೆ! Bill sent to ${sale.customer_phone}`, 'success');
    } catch (e) {
        showToast('Failed to send bill', 'error');
    }
}

// Init
document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('salesTableBody')) {
        loadSales();
        document.getElementById('dateFrom')?.addEventListener('change', loadSales);
        document.getElementById('dateTo')?.addEventListener('change', loadSales);
    }
});

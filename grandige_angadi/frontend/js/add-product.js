let categories = [];
let bulkProducts = [];

async function loadCategories() {
    try {
        categories = await apiCall('/api/products/categories/list');
        if (window.VoiceInput) {
            VoiceInput.setContext({
                categories: categories.map(c => c.name_en || c.name).filter(Boolean),
            });
        }
    } catch (e) {
        console.error('Failed to load categories:', e);
    }
}

async function addSingleProduct(e) {
    e.preventDefault();
    const form = e.target;
    const data = {
        name: form.name.value.trim(),
        name_kn: form.name_kn.value.trim(),
        category: form.category.value,
        brand: form.brand.value.trim(),
        price: parseFloat(form.price.value),
        cost_price: parseFloat(form.cost_price.value),
        gst_number: form.gst_number.value.trim(),
        gst_percent: parseFloat(form.gst_percent.value) || 0,
        quantity: parseFloat(form.quantity.value),
        min_stock: parseInt(form.min_stock.value) || 5,
        description: form.description.value.trim(),
        unit: form.unit.value,
    };

    if (!data.name || !data.category || !data.price || !data.cost_price) {
        showToast('Please fill all required fields', 'error');
        return;
    }

    try {
        await apiCall('/api/products/', 'POST', data);
        showToast('ಉತ್ಪನ್ನ ಯಶಸ್ವಿಯಾಗಿ ಸೇರಿಸಲಾಗಿದೆ! Product added successfully!');
        form.reset();
    } catch (e) {
        // handled by apiCall
    }
}

function addBulkRow() {
    const container = document.getElementById('bulkRows');
    const index = container.children.length;
    const row = document.createElement('div');
    row.className = 'bulk-row';
    row.style.cssText = 'display:grid; grid-template-columns:minmax(180px,2fr) minmax(140px,1.4fr) minmax(110px,1fr) minmax(110px,1fr) minmax(90px,0.8fr) minmax(130px,1fr) minmax(110px,1fr) minmax(120px,1fr) auto; gap:8px; margin-bottom:8px; align-items:end; min-width:1180px;';
    row.innerHTML = `
        <div class="form-group" style="margin:0">
            ${index === 0 ? '<label>Product Name</label>' : ''}
            <input type="text" class="form-control" placeholder="Name" name="b_name">
        </div>
        <div class="form-group" style="margin:0">
            ${index === 0 ? '<label>Category</label>' : ''}
            <input type="text" class="form-control" placeholder="Category" name="b_category">
        </div>
        <div class="form-group" style="margin:0">
            ${index === 0 ? '<label>Selling Price</label>' : ''}
            <input type="number" class="form-control" placeholder="Sell" name="b_price" step="0.01" min="0.01">
        </div>
        <div class="form-group" style="margin:0">
            ${index === 0 ? '<label>Cost Price</label>' : ''}
            <input type="number" class="form-control" placeholder="Cost" name="b_cost" step="0.01" min="0.01">
        </div>
        <div class="form-group" style="margin:0">
            ${index === 0 ? '<label>GST %</label>' : ''}
            <input type="number" class="form-control" placeholder="GST %" name="b_gst_percent" step="0.01" min="0" max="100" value="0">
        </div>
        <div class="form-group" style="margin:0">
            ${index === 0 ? '<label>GST No. / HSN</label>' : ''}
            <input type="text" class="form-control" placeholder="GST/HSN" name="b_gst_number">
        </div>
        <div class="form-group" style="margin:0">
            ${index === 0 ? '<label>Quantity</label>' : ''}
            <input type="number" class="form-control" placeholder="Qty" name="b_qty" value="1" min="0">
        </div>
        <div class="form-group" style="margin:0">
            ${index === 0 ? '<label>Unit</label>' : ''}
            <select class="form-control" name="b_unit">
                <option value="piece">Piece</option>
                <option value="kg">Kg</option>
                <option value="pack">Pack</option>
                <option value="box">Box</option>
                <option value="dozen">Dozen</option>
                <option value="set">Set</option>
            </select>
        </div>
        <button type="button" class="btn btn-sm btn-danger btn-icon" onclick="this.parentElement.remove()" style="margin-bottom:0">x</button>
    `;
    container.appendChild(row);
    setupUnitQtySync(row.querySelector('[name="b_unit"]'), row.querySelector('[name="b_qty"]'));
}

async function submitBulkProducts() {
    const rows = document.querySelectorAll('.bulk-row');
    const products = [];

    rows.forEach(row => {
        const name = row.querySelector('[name="b_name"]').value.trim();
        const category = row.querySelector('[name="b_category"]').value;
        const price = parseFloat(row.querySelector('[name="b_price"]').value);
        const cost = parseFloat(row.querySelector('[name="b_cost"]').value);
        const gstPercent = parseFloat(row.querySelector('[name="b_gst_percent"]').value) || 0;
        const gstNumber = row.querySelector('[name="b_gst_number"]').value.trim();
        const qty = parseFloat(row.querySelector('[name="b_qty"]').value) || 1;
        const unit = row.querySelector('[name="b_unit"]').value;

        if (name && category && price && cost) {
            products.push({
                name,
                category,
                price,
                cost_price: cost,
                gst_number: gstNumber,
                gst_percent: gstPercent,
                quantity: qty,
                unit,
                min_stock: 5,
                name_kn: '',
                brand: '',
                description: '',
            });
        }
    });

    if (products.length === 0) {
        showToast('Please fill at least one product row', 'error');
        return;
    }

    try {
        const result = await apiCall('/api/products/bulk', 'POST', products);
        showToast(`${products.length} products added successfully!`);
        document.getElementById('bulkRows').innerHTML = '';
        addBulkRow();
    } catch (e) {
        // handled
    }
}

// Toggle qty input step based on unit selection
function setupUnitQtySync(unitSelect, qtyInput) {
    if (!unitSelect || !qtyInput) return;
    unitSelect.addEventListener('change', () => {
        const isKg = unitSelect.value === 'kg';
        qtyInput.step = isKg ? '0.01' : '1';
        qtyInput.min = isKg ? '0.01' : '0';
        if (!isKg && qtyInput.value) qtyInput.value = Math.ceil(parseFloat(qtyInput.value) || 1);
    });
}

document.addEventListener('DOMContentLoaded', () => {
    loadCategories();

    const singleForm = document.getElementById('singleProductForm');
    if (singleForm) {
        singleForm.addEventListener('submit', addSingleProduct);
        setupUnitQtySync(singleForm.querySelector('[name="unit"]'), singleForm.querySelector('[name="quantity"]'));
    }

    // Add initial bulk row
    if (document.getElementById('bulkRows')) {
        setTimeout(() => addBulkRow(), 500);
    }
});

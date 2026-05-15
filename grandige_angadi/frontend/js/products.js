let allProducts = [];
let categories = [];
let soldQuantities = {};

async function loadCategories() {
    try {
        categories = await apiCall('/api/products/categories/list');
        updateVoiceContext();
    } catch (e) {
        console.error('Failed to load categories:', e);
    }
}

function updateVoiceContext() {
    if (!window.VoiceInput) return;
    VoiceInput.setContext({
        products: allProducts,
        categories: categories.map(c => c.name_en || c.name).filter(Boolean),
    });
}

async function loadProducts(category = '', search = '', lowStock = false) {
    const container = document.getElementById('productsTableBody');
    if (!container) return;

    container.innerHTML = '<tr><td colspan="9"><div class="loading"><div class="spinner"></div></div></td></tr>';

    try {
        let url = '/api/products/?';
        if (category) url += `category=${encodeURIComponent(category)}&`;
        if (search) url += `search=${encodeURIComponent(search)}&`;
        if (lowStock) url += 'low_stock=true&';

        allProducts = await apiCall(url);
        // Fetch sold quantities in parallel
        try { soldQuantities = await apiCall('/api/products/sold-quantities'); } catch(e) { soldQuantities = {}; }
        updateVoiceContext();
        renderProducts(allProducts);
    } catch (e) {
        container.innerHTML = '<tr><td colspan="9"><div class="empty-state"><h3>Failed to load products</h3></div></td></tr>';
    }
}

function renderProducts(products) {
    const container = document.getElementById('productsTableBody');
    if (!container) return;

    if (products.length === 0) {
        container.innerHTML = `
            <tr><td colspan="9">
                <div class="empty-state">
                    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>
                    <h3>ಯಾವುದೇ ಉತ್ಪನ್ನಗಳಿಲ್ಲ</h3>
                    <p>No products found. Add your first product!</p>
                </div>
            </td></tr>`;
        return;
    }

    container.innerHTML = products.map(p => {
        const stockClass = p.quantity <= p.min_stock ? 'badge-danger' : 'badge-success';
        const stockLabel = p.quantity <= p.min_stock ? 'Low Stock' : 'In Stock';
        return `
        <tr>
            <td><strong>${p.name}</strong>${p.name_kn ? `<br><small style="color:var(--text-muted)">${p.name_kn}</small>` : ''}</td>
            <td>${p.category}</td>
            <td>${p.brand || '-'}</td>
            <td><strong>${formatCurrency(p.price)}</strong></td>
            <td>${formatCurrency(p.cost_price)}</td>
            <td>${Number(p.gst_percent || 0)}%${p.gst_number ? `<br><small>${p.gst_number}</small>` : ''}</td>
            <td>
                <span class="badge ${stockClass}">${p.quantity} ${p.unit}</span>
                ${p.quantity <= p.min_stock ? '<br><small style="color:var(--danger)">⚠ ' + stockLabel + '</small>' : ''}
            </td>
            <td>
                <span class="badge badge-info">${soldQuantities[p.id] || 0} ${p.unit}</span>
            </td>
            <td>
                <button class="btn btn-sm btn-outline" onclick="editProduct('${p.id}')">Edit</button>
                <button class="btn btn-sm btn-danger" onclick="deleteProduct('${p.id}', '${p.name}')">Delete</button>
            </td>
        </tr>`;
    }).join('');

    // Update count
    const countEl = document.getElementById('productCount');
    if (countEl) countEl.textContent = `${products.length} products`;
}

function applyFilters() {
    const category = document.getElementById('filterCategory')?.value || '';
    const search = document.getElementById('searchInput')?.value || '';
    const lowStock = document.getElementById('filterLowStock')?.checked || false;
    loadProducts(category, search, lowStock);
}

async function deleteProduct(id, name) {
    if (!confirm(`Are you sure you want to delete "${name}"?`)) return;
    try {
        await apiCall(`/api/products/${id}`, 'DELETE');
        showToast('Product deleted successfully');
        loadProducts();
    } catch (e) {
        // error already shown by apiCall
    }
}

function editProduct(id) {
    const product = allProducts.find(p => p.id === id);
    if (!product) return;

    document.getElementById('editProductId').value = product.id;
    document.getElementById('editName').value = product.name;
    document.getElementById('editNameKn').value = product.name_kn;
    document.getElementById('editBrand').value = product.brand;
    document.getElementById('editPrice').value = product.price;
    document.getElementById('editCostPrice').value = product.cost_price;
    document.getElementById('editGstNumber').value = product.gst_number || '';
    document.getElementById('editGstPercent').value = product.gst_percent || 0;
    document.getElementById('editQuantity').value = parseFloat(product.quantity);
    document.getElementById('editMinStock').value = parseFloat(product.min_stock);
    document.getElementById('editUnit').value = product.unit;

    // Adjust qty step based on unit
    const isKg = product.unit === 'kg';
    document.getElementById('editQuantity').step = isKg ? '0.01' : '1';
    document.getElementById('editMinStock').step = isKg ? '0.01' : '1';

    // Set category text input
    document.getElementById('editCategory').value = product.category;

    document.getElementById('editModal').classList.add('active');
}

function closeEditModal() {
    document.getElementById('editModal').classList.remove('active');
}

async function saveEditProduct() {
    const id = document.getElementById('editProductId').value;
    const data = {
        name: document.getElementById('editName').value,
        name_kn: document.getElementById('editNameKn').value,
        category: document.getElementById('editCategory').value,
        brand: document.getElementById('editBrand').value,
        price: parseFloat(document.getElementById('editPrice').value),
        cost_price: parseFloat(document.getElementById('editCostPrice').value),
        gst_number: document.getElementById('editGstNumber').value.trim(),
        gst_percent: parseFloat(document.getElementById('editGstPercent').value) || 0,
        quantity: parseFloat(document.getElementById('editQuantity').value),
        min_stock: parseFloat(document.getElementById('editMinStock').value),
        unit: document.getElementById('editUnit').value,
    };

    try {
        await apiCall(`/api/products/${id}`, 'PUT', data);
        showToast('Product updated successfully');
        closeEditModal();
        loadProducts();
    } catch (e) {
        // error shown by apiCall
    }
}

// Initialize on page load
document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('productsTableBody')) {
        loadCategories().then(() => loadProducts());

        document.getElementById('searchInput')?.addEventListener('input', debounce(applyFilters, 400));
        document.getElementById('filterCategory')?.addEventListener('input', debounce(applyFilters, 400));
        document.getElementById('filterLowStock')?.addEventListener('change', applyFilters);

        // Sync edit unit → qty step
        document.getElementById('editUnit')?.addEventListener('change', function() {
            const isKg = this.value === 'kg';
            document.getElementById('editQuantity').step = isKg ? '0.01' : '1';
            document.getElementById('editMinStock').step = isKg ? '0.01' : '1';
        });
    }
});

function debounce(fn, delay) {
    let timer;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}

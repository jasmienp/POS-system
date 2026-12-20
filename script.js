const products = [
  { id: 1, name: "Sparkling Water", price: 2.49, category: "Drinks", emoji: "🥤", color: "#eaf3f4" },
  { id: 2, name: "Orange Juice", price: 4.25, category: "Drinks", emoji: "🍊", color: "#fff0dd" },
  { id: 3, name: "Whole Milk", price: 3.89, category: "Fresh", emoji: "🥛", color: "#edf1f7" },
  { id: 4, name: "Sourdough Bread", price: 5.99, category: "Bakery", emoji: "🍞", color: "#f5ead7" },
  { id: 5, name: "Greek Yogurt", price: 6.49, category: "Fresh", emoji: "🥣", color: "#eef2e6" },
  { id: 6, name: "Sea Salt Chips", price: 3.79, category: "Snacks", emoji: "🥨", color: "#edf1dd" },
  { id: 7, name: "Fresh Bananas", price: 1.89, category: "Fresh", emoji: "🍌", color: "#fff7d9" },
  { id: 8, name: "Dark Chocolate", price: 4.49, category: "Snacks", emoji: "🍫", color: "#eee9e4" },
];

const cart = new Map();
let activeCategory = "All";

let productGrid = document.querySelector("#product-grid");
let cartItems = document.querySelector("#cart-items");
let searchInput = document.querySelector("#search");
const appContent = document.querySelector("#app-content");
const checkoutMarkup = appContent.innerHTML;

document.querySelector("#today").textContent = new Intl.DateTimeFormat("en-US", {
  weekday: "long", month: "long", day: "numeric", year: "numeric"
}).format(new Date());

function renderProducts() {
  const search = searchInput.value.trim().toLowerCase();
  const visible = products.filter((product) =>
    (activeCategory === "All" || product.category === activeCategory) &&
    product.name.toLowerCase().includes(search)
  );

  productGrid.innerHTML = visible.map((product) => `
    <article class="product-card">
      <div class="product-art" style="--art-bg: ${product.color}">${product.emoji}</div>
      <h3>${product.name}</h3>
      <p>$${product.price.toFixed(2)}</p>
      <button class="add-product" data-id="${product.id}" aria-label="Add ${product.name}">+</button>
    </article>
  `).join("");

  if (!visible.length) {
    productGrid.innerHTML = '<p style="grid-column:1/-1;color:#87928e;padding:30px;text-align:center">No products found</p>';
  }
}

function renderCart() {
  const entries = [...cart.entries()];
  const count = entries.reduce((sum, [, quantity]) => sum + quantity, 0);

  document.querySelector("#item-count").textContent = `${count} ${count === 1 ? "item" : "items"}`;

  if (!entries.length) {
    cartItems.innerHTML = `
      <div class="empty-cart">
        <div class="empty-icon">
          <svg viewBox="0 0 24 24"><path d="M3 3h2l2.4 11.2a2 2 0 0 0 2 1.6h7.8a2 2 0 0 0 2-1.6L21 7H6" /><circle cx="10" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></svg>
        </div>
        <strong>Your cart is empty</strong>
        <span>Select a product to begin</span>
      </div>`;
  } else {
    cartItems.innerHTML = entries.map(([id, quantity]) => {
      const product = products.find((item) => item.id === id);
      return `
        <div class="cart-line">
          <div class="cart-thumb" style="--art-bg:${product.color}">${product.emoji}</div>
          <div class="cart-info">
            <strong>${product.name}</strong>
            <small>$${product.price.toFixed(2)} each</small>
          </div>
          <div class="cart-control">
            <b>$${(product.price * quantity).toFixed(2)}</b>
            <div class="quantity">
              <button data-action="decrease" data-id="${id}" aria-label="Decrease quantity">−</button>
              <span>${quantity}</span>
              <button data-action="increase" data-id="${id}" aria-label="Increase quantity">+</button>
            </div>
          </div>
        </div>`;
    }).join("");
  }

  const subtotal = entries.reduce((sum, [id, quantity]) => {
    const product = products.find((item) => item.id === id);
    return sum + product.price * quantity;
  }, 0);
  const tax = subtotal * 0.08;
  const total = subtotal + tax;

  document.querySelector("#subtotal").textContent = `$${subtotal.toFixed(2)}`;
  document.querySelector("#tax").textContent = `$${tax.toFixed(2)}`;
  document.querySelector("#total").textContent = `$${total.toFixed(2)}`;
  document.querySelector("#checkout-total").textContent = `$${total.toFixed(2)}`;
  document.querySelector("#checkout-button").disabled = count === 0;
}

productGrid.addEventListener("click", (event) => {
  const button = event.target.closest(".add-product");
  if (!button) return;
  const id = Number(button.dataset.id);
  cart.set(id, (cart.get(id) || 0) + 1);
  renderCart();
});

cartItems.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const id = Number(button.dataset.id);
  const next = cart.get(id) + (button.dataset.action === "increase" ? 1 : -1);
  if (next <= 0) cart.delete(id);
  else cart.set(id, next);
  renderCart();
});

document.querySelector("#categories").addEventListener("click", (event) => {
  const button = event.target.closest(".category");
  if (!button) return;
  activeCategory = button.dataset.category;
  document.querySelectorAll(".category").forEach((item) => item.classList.toggle("active", item === button));
  renderProducts();
});

function setupCheckout() {
  appContent.className = "checkout-layout";
  productGrid = document.querySelector("#product-grid");
  cartItems = document.querySelector("#cart-items");
  searchInput = document.querySelector("#search");

  document.querySelector("#product-grid").addEventListener("click", (event) => {
    const button = event.target.closest(".add-product");
    if (!button) return;
    const id = Number(button.dataset.id);
    cart.set(id, (cart.get(id) || 0) + 1);
    renderCart();
  });

  document.querySelector("#cart-items").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const id = Number(button.dataset.id);
    const next = cart.get(id) + (button.dataset.action === "increase" ? 1 : -1);
    if (next <= 0) cart.delete(id);
    else cart.set(id, next);
    renderCart();
  });

  document.querySelector("#categories").addEventListener("click", (event) => {
    const button = event.target.closest(".category");
    if (!button) return;
    activeCategory = button.dataset.category;
    document.querySelectorAll(".category").forEach((item) => item.classList.toggle("active", item === button));
    renderProducts();
  });

  document.querySelector("#clear-cart").addEventListener("click", () => {
    cart.clear();
    renderCart();
  });

  document.querySelector("#checkout-button").addEventListener("click", () => {
    if (!cart.size) return;
    const button = document.querySelector("#checkout-button");
    button.innerHTML = "<span>Payment Complete</span><strong>✓</strong>";
    setTimeout(() => {
      cart.clear();
      renderCart();
      button.innerHTML = '<span>Checkout</span><strong id="checkout-total">$0.00</strong>';
    }, 900);
  });

  document.querySelector("#search").addEventListener("input", renderProducts);
  renderProducts();
  renderCart();
}

const orders = [
  ["#1048", "Maya Johnson", "Sparkling Water, 2 items", "$18.42", "Completed"],
  ["#1047", "Daniel Wilson", "Sourdough Bread, 3 items", "$24.16", "Completed"],
  ["#1046", "Walk-in Customer", "Fresh Bananas, 5 items", "$12.80", "Pending"],
  ["#1045", "Emma Davis", "Greek Yogurt, 2 items", "$15.68", "Completed"],
  ["#1044", "Liam Smith", "Dark Chocolate, 4 items", "$31.24", "Completed"],
];

const customers = [
  ["MJ", "Maya Johnson", "maya.j@email.com", "24", "$684.20", "Today"],
  ["DW", "Daniel Wilson", "daniel.w@email.com", "18", "$521.80", "Yesterday"],
  ["ED", "Emma Davis", "emma.d@email.com", "32", "$912.40", "Dec 18"],
  ["LS", "Liam Smith", "liam.s@email.com", "11", "$286.50", "Dec 16"],
  ["SO", "Sophia Chen", "sophia.c@email.com", "27", "$773.10", "Dec 14"],
];

function tableStatus(value) {
  const className = value.toLowerCase().replace(" ", "-");
  return `<span class="status ${className}">${value}</span>`;
}

function renderOrders() {
  appContent.className = "page";
  appContent.innerHTML = `
    <div class="page-toolbar">
      <div class="page-actions">
        <input class="page-search" type="search" placeholder="Search orders" />
        <button class="secondary-button">Filter</button>
      </div>
      <button class="primary-button">+ New Order</button>
    </div>
    <div class="panel">
      <div class="panel-header"><h3>Recent orders</h3><a href="#">View all</a></div>
      <table class="data-table">
        <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Status</th></tr></thead>
        <tbody>${orders.map((row) => `<tr><td class="table-main">${row[0]}</td><td>${row[1]}</td><td>${row[2]}</td><td>${row[3]}</td><td>${tableStatus(row[4])}</td></tr>`).join("")}</tbody>
      </table>
    </div>`;
}

function renderProductsPage() {
  appContent.className = "page";
  appContent.innerHTML = `
    <div class="page-toolbar">
      <div class="page-actions">
        <input class="page-search" type="search" placeholder="Search products" />
        <button class="secondary-button">Category</button>
      </div>
      <button class="primary-button">+ Add Product</button>
    </div>
    <div class="panel">
      <div class="panel-header"><h3>Product inventory</h3><a href="#">Export</a></div>
      <table class="data-table">
        <thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th></tr></thead>
        <tbody>${products.map((product, index) => {
          const stock = [48, 32, 24, 18, 42, 9, 36, 7][index];
          const status = stock < 10 ? "Low" : "In Stock";
          return `<tr><td class="table-main"><span class="product-table-art" style="background:${product.color}">${product.emoji}</span>${product.name}</td><td>${product.category}</td><td>$${product.price.toFixed(2)}</td><td>${stock} units</td><td><span class="status ${status.toLowerCase().replace(" ", "-")}">${status}</span></td></tr>`;
        }).join("")}</tbody>
      </table>
    </div>`;
}

function renderCustomers() {
  appContent.className = "page";
  appContent.innerHTML = `
    <div class="page-toolbar">
      <div class="page-actions">
        <input class="page-search" type="search" placeholder="Search customers" />
        <button class="secondary-button">Filter</button>
      </div>
      <button class="primary-button">+ Add Customer</button>
    </div>
    <div class="panel">
      <div class="panel-header"><h3>Customers</h3><a href="#">View all</a></div>
      <table class="data-table">
        <thead><tr><th>Customer</th><th>Email</th><th>Orders</th><th>Total spent</th><th>Last visit</th></tr></thead>
        <tbody>${customers.map((row) => `<tr><td><div class="customer-cell"><div class="customer-avatar">${row[0]}</div><strong>${row[1]}</strong></div></td><td>${row[2]}</td><td>${row[3]}</td><td>${row[4]}</td><td>${row[5]}</td></tr>`).join("")}</tbody>
      </table>
    </div>`;
}

function renderReports() {
  appContent.className = "page";
  appContent.innerHTML = `
    <div class="metric-grid">
      <div class="metric-card"><span>Gross sales</span><strong>$12,842</strong><small>↑ 8.2% this week</small></div>
      <div class="metric-card"><span>Orders</span><strong>486</strong><small>↑ 5.4% this week</small></div>
      <div class="metric-card"><span>Average order</span><strong>$26.42</strong><small>↑ 2.1% this week</small></div>
      <div class="metric-card"><span>Customers</span><strong>312</strong><small>↑ 12.8% this week</small></div>
    </div>
    <div class="report-layout">
      <div class="panel chart-panel">
        <div class="panel-header" style="height:38px;padding:0 0 12px"><h3>Sales overview</h3><button class="secondary-button">This week</button></div>
        <div class="chart-bars">
          ${[52,68,46,82,76,92,64].map((height, index) => `<div class="bar-wrap"><div class="bar" style="height:${height}%"></div><small>${["Mon","Tue","Wed","Thu","Fri","Sat","Sun"][index]}</small></div>`).join("")}
        </div>
      </div>
      <div class="panel">
        <div class="panel-header"><h3>Sales by category</h3></div>
        <div class="category-list">
          ${[["Fresh",82,"$4,890"],["Drinks",68,"$3,420"],["Snacks",54,"$2,380"],["Bakery",38,"$1,152"]].map(([name,width,amount]) => `<div class="category-row"><span>${name}</span><div class="category-track"><span style="width:${width}%"></span></div><strong>${amount}</strong></div>`).join("")}
        </div>
      </div>
    </div>`;
}

function renderSettings() {
  appContent.className = "page";
  appContent.innerHTML = `
    <div class="settings-layout">
      <div class="panel settings-menu">
        <button class="active">Store details</button><button>Payment methods</button><button>Tax settings</button><button>Receipts</button><button>Team members</button>
      </div>
      <div class="panel settings-form">
        <h3>Store details</h3>
        <div class="form-grid">
          <div class="form-field full"><label>Store name</label><input value="FreshMart Downtown" /></div>
          <div class="form-field"><label>Email address</label><input value="hello@freshmart.com" /></div>
          <div class="form-field"><label>Phone number</label><input value="(555) 123-4567" /></div>
          <div class="form-field full"><label>Address</label><input value="128 Market Street, Portland, OR" /></div>
          <div class="form-field"><label>Currency</label><select><option>USD - US Dollar</option></select></div>
          <div class="form-field"><label>Timezone</label><select><option>Pacific Time (PT)</option></select></div>
        </div>
        <div class="form-actions"><button class="secondary-button" style="margin-right:8px">Cancel</button><button class="primary-button">Save changes</button></div>
      </div>
    </div>`;
}

document.querySelectorAll(".nav-item").forEach((item) => {
  item.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach((navItem) => navItem.classList.remove("active"));
    item.classList.add("active");
    const view = item.dataset.view;
    document.querySelector("#page-title").textContent = view;

    if (view === "Checkout") {
      appContent.innerHTML = checkoutMarkup;
      setupCheckout();
    } else if (view === "Orders") renderOrders();
    else if (view === "Products") renderProductsPage();
    else if (view === "Customers") renderCustomers();
    else if (view === "Reports") renderReports();
    else if (view === "Settings") renderSettings();
  });
});

document.querySelector("#clear-cart").addEventListener("click", () => {
  cart.clear();
  renderCart();
});

document.querySelector("#checkout-button").addEventListener("click", () => {
  if (!cart.size) return;
  const button = document.querySelector("#checkout-button");
  button.innerHTML = "<span>Payment Complete</span><strong>✓</strong>";
  setTimeout(() => {
    cart.clear();
    renderCart();
    button.innerHTML = '<span>Checkout</span><strong id="checkout-total">$0.00</strong>';
  }, 900);
});

searchInput.addEventListener("input", renderProducts);
renderProducts();
renderCart();

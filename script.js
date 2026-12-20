import { auth, db, googleProvider } from "./firebase.js";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
} from "firebase/auth";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";

const products = [];
const cart = new Map();
let quoteNumber = 0;
let productSubscription = null;
let orderSubscription = null;
let paymentEntries = [];
let activePaymentMethod = "Cash";
let paymentEntryNumber = 0;
let isSavingOrder = false;
const checkoutMetadata = {
  customerName: "",
  orderType: "Regular",
  expectedCompletionDate: "",
  orderNotes: "",
};
let orderDetailsRequest = 0;
const appContent = document.querySelector("#app-content");
const transactionDialog = document.querySelector("#transaction-dialog");
const checkoutMarkup = appContent.innerHTML;
const checkoutServices = [
  { id: "paper", name: "Paper Printing", category: "Printing", icon: "📄", unit: "page", priceHint: "From ₱3 per page" },
  { id: "photo", name: "Photo Printing", category: "Photo Printing", icon: "🖼️", unit: "set", priceHint: "₱50 per set" },
  { id: "xerox", name: "Xerox Photocopy", category: "Xerox Photocopy", icon: "📑", unit: "page", priceHint: "From ₱2 per page" },
  { id: "tarpaulin", name: "Tarpaulin Printing", category: "Tarpaulin", icon: "🪧", unit: "tarpaulin", priceHint: "₱50 per sq. ft." },
  { id: "bookbinding", name: "Bookbinding", category: "Book Binding", icon: "📚", unit: "book", priceHint: "From ₱100 per book" },
];
const servicePrices = {
  paper: {
    size: { short: 3, long: 5 },
    color: { bw: 0, colored: 5 },
    paperType: { bond: 0, vellum: 5, photo: 10 },
  },
  photo: { package: 50 },
  bookbinding: { binding: { hardcopy: 150, softcopy: 100 }, rush: 100 },
  xerox: {
    size: { short: 2, long: 3 },
    color: { bw: 0, colored: 3 },
  },
  tarpaulin: { perSquareFoot: 50, customDesign: 100 },
};
const moneyFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
});

const orders = [];
const orderStatuses = ["Pending", "Processing", "Ready for Pickup", "Completed", "Cancelled"];

const customers = [
  { initials: "MJ", name: "Maya Johnson", email: "maya.j@email.com", orders: 24, spent: 684.20, lastVisit: "Today" },
  { initials: "DW", name: "Daniel Wilson", email: "daniel.w@email.com", orders: 18, spent: 521.80, lastVisit: "Yesterday" },
  { initials: "ED", name: "Emma Davis", email: "emma.d@email.com", orders: 32, spent: 912.40, lastVisit: "Dec 18" },
  { initials: "LS", name: "Liam Smith", email: "liam.s@email.com", orders: 11, spent: 286.50, lastVisit: "Dec 16" },
  { initials: "SO", name: "Sophia Chen", email: "sophia.c@email.com", orders: 27, spent: 773.10, lastVisit: "Dec 14" },
];

const money = (amount) => moneyFormatter.format(amount);
const roundCurrency = (amount) => Math.round((amount + Number.EPSILON) * 100) / 100;
const lineSubtotal = (line) => roundCurrency(line.unitPrice * line.quantity + (Number(line.fixedFee) || 0));
const cartSubtotal = (entries) => entries.reduce((sum, line) => sum + lineSubtotal(line), 0);
const cartTotals = (entries = [...cart.values()]) => {
  const subtotal = cartSubtotal(entries);
  const tax = roundCurrency(subtotal * 0.08);
  return { subtotal, tax, total: subtotal + tax };
};
const dateTimeFormatter = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short" });
const dateFormatter = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium" });
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character]));

document.querySelector("#today").textContent = new Intl.DateTimeFormat("en-US", {
  weekday: "long", month: "long", day: "numeric", year: "numeric",
}).format(new Date());

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => toast.classList.remove("visible"), 2400);
}

function productDetails(product) {
  const attributes = [];
  if (product.size) attributes.push(product.size);
  if (product.colorMode && product.colorMode !== "Not applicable") attributes.push(product.colorMode);
  if (product.paperType) attributes.push(product.paperType);
  if (product.bindingType) attributes.push(product.bindingType);
  if (product.dimensions) attributes.push(product.dimensions);
  if (product.details) attributes.push(product.details);
  return attributes.join(" · ");
}

function productIcon(category) {
  return {
    Printing: "📄",
    "Photo Printing": "🖼️",
    "Xerox Photocopy": "📑",
    "Book Binding": "📚",
    Tarpaulin: "🖼️",
    Other: "🖨️",
  }[category] || "🖨️";
}

function renderServices() {
  const serviceGrid = document.querySelector("#service-grid");
  if (!serviceGrid) return;
  serviceGrid.innerHTML = checkoutServices.map((service) => `
    <button type="button" class="service-tile" data-service-id="${service.id}">
      <span class="service-tile-icon" aria-hidden="true">${service.icon}</span>
      <span class="service-tile-copy">
        <strong>${service.name}</strong>
        <small>${service.priceHint}</small>
      </span>
      <span class="service-tile-action">Configure <span aria-hidden="true">→</span></span>
    </button>`).join("");
}

function renderCart() {
  const entries = [...cart.values()];
  const itemCount = document.querySelector("#item-count");
  if (!itemCount) return;

  itemCount.textContent = `${entries.length} ${entries.length === 1 ? "item" : "items"}`;
  document.querySelector("#cart-items").innerHTML = entries.length
    ? entries.map((line) => `
        <div class="cart-line">
          <div class="cart-thumb">${productIcon(line.category)}</div>
          <div class="cart-info">
            <strong class="cart-line-name">${escapeHtml(line.name)}</strong>
            <small class="cart-line-description">${escapeHtml(line.description)}</small>
            <div class="cart-line-values">
              <span><small>Quantity</small><b>${line.quantity} ${escapeHtml(line.unit)}${line.quantity === 1 ? "" : "s"}</b></span>
              <span><small>Unit price</small><b>${money(line.unitPrice)}</b></span>
              <span><small>Subtotal</small><b>${money(lineSubtotal(line))}</b></span>
            </div>
            <div class="cart-line-actions">
              <div class="quantity">
                <button type="button" data-action="decrease" data-id="${escapeHtml(line.key)}" aria-label="Decrease ${escapeHtml(line.name)} quantity">−</button>
                <span>${line.quantity}</span>
                <button type="button" data-action="increase" data-id="${escapeHtml(line.key)}" aria-label="Increase ${escapeHtml(line.name)} quantity">+</button>
              </div>
              <button type="button" class="cart-item-edit" data-action="edit-cart-item" data-id="${escapeHtml(line.key)}">Edit</button>
              <button type="button" class="cart-item-remove" data-action="remove-cart-item" data-id="${escapeHtml(line.key)}">Remove</button>
            </div>
          </div>
        </div>`).join("")
    : `<div class="empty-cart">
        <div class="empty-icon"><svg viewBox="0 0 24 24"><path d="M3 3h2l2.4 11.2a2 2 0 0 0 2 1.6h7.8a2 2 0 0 0 2-1.6L21 7H6" /><circle cx="10" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></svg></div>
        <strong>Your cart is empty</strong><span>Select a product to begin</span>
      </div>`;

  const totals = cartTotals(entries);
  document.querySelector("#subtotal").textContent = money(totals.subtotal);
  document.querySelector("#tax").textContent = money(totals.tax);
  document.querySelector("#total").textContent = money(totals.total);
  document.querySelector("#checkout-total").textContent = money(totals.total);
  document.querySelector("#transaction-subtotal").textContent = money(totals.subtotal);
  document.querySelector("#transaction-tax").textContent = money(totals.tax);
  document.querySelector("#transaction-total").textContent = money(totals.total);
  document.querySelector("#checkout-button").disabled = entries.length === 0;
  updatePaymentSummary();
}

function renderCheckout() {
  appContent.className = "checkout-layout";
  appContent.innerHTML = checkoutMarkup;
  renderServices();
  document.querySelector("#customer-name").value = checkoutMetadata.customerName;
  document.querySelector("#order-type").value = checkoutMetadata.orderType;
  document.querySelector("#expected-completion-date").value = checkoutMetadata.expectedCompletionDate;
  document.querySelector("#order-notes").value = checkoutMetadata.orderNotes;
  document.querySelector("#expected-completion-date").min = localDateInputValue();
  updateExpectedCompletionField();
  renderPaymentMethodButtons();
  renderPaymentEntries();
  renderCart();
}

function openTransactionDialog() {
  if (!cart.size) {
    showToast("Add at least one service before checkout.");
    return;
  }
  document.querySelector("#customer-name").value = checkoutMetadata.customerName;
  document.querySelector("#order-type").value = checkoutMetadata.orderType;
  document.querySelector("#expected-completion-date").value = checkoutMetadata.expectedCompletionDate;
  document.querySelector("#expected-completion-date").min = localDateInputValue();
  document.querySelector("#order-notes").value = checkoutMetadata.orderNotes;
  updateExpectedCompletionField();
  renderPaymentMethodButtons();
  renderPaymentEntries();
  renderCart();
  transactionDialog.showModal();
}

function localDateInputValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function renderPaymentMethodButtons() {
  document.querySelectorAll(".payment-method").forEach((button) => {
    const active = button.dataset.method === activePaymentMethod;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  const addButton = document.querySelector(".add-payment-button");
  if (addButton) addButton.textContent = `+ Add ${activePaymentMethod} payment`;
}

function renderPaymentEntries() {
  const container = document.querySelector("#payment-entries");
  if (!container) return;
  container.innerHTML = paymentEntries.length
    ? paymentEntries.map((payment) => `
      <div class="payment-entry" data-payment-id="${escapeHtml(payment.id)}">
        <div class="payment-entry-heading"><strong>${escapeHtml(payment.method)}</strong><button type="button" class="payment-remove" data-action="remove-payment" data-id="${escapeHtml(payment.id)}" aria-label="Remove ${escapeHtml(payment.method)} payment">Remove</button></div>
        <label>Amount received (PHP)<input class="payment-amount" type="number" min="0.01" step="0.01" value="${escapeHtml(payment.amount)}" placeholder="0.00" required></label>
        ${payment.method === "GCash"
          ? `<label>GCash reference (optional)<input class="payment-reference" type="text" maxlength="80" value="${escapeHtml(payment.referenceNumber)}" placeholder="Reference number"></label>`
          : ""}
      </div>`).join("")
    : '<p class="payment-empty">Choose a method and add a payment.</p>';
  updatePaymentSummary();
}

function syncPaymentEntriesFromDOM() {
  document.querySelectorAll(".payment-entry").forEach((row) => {
    const payment = paymentEntries.find((entry) => entry.id === row.dataset.paymentId);
    if (!payment) return;
    const amountInput = row.querySelector(".payment-amount");
    const referenceInput = row.querySelector(".payment-reference");
    payment.amount = amountInput.value;
    payment.referenceNumber = referenceInput ? referenceInput.value.trim() : "";
  });
  updatePaymentSummary();
}

function calculatePaymentSummary(total) {
  const invalidEntry = paymentEntries.some((payment) => {
    const amount = Number(payment.amount);
    return !["Cash", "GCash"].includes(payment.method) || !Number.isFinite(amount) || amount <= 0;
  });
  const validEntries = paymentEntries.filter((payment) => {
    const amount = Number(payment.amount);
    return ["Cash", "GCash"].includes(payment.method) && Number.isFinite(amount) && amount > 0;
  });
  const totalPaid = roundCurrency(validEntries.reduce((sum, payment) => sum + Number(payment.amount), 0));
  const gcashPaid = roundCurrency(validEntries
    .filter((payment) => payment.method === "GCash")
    .reduce((sum, payment) => sum + Number(payment.amount), 0));
  const cashPaid = roundCurrency(validEntries
    .filter((payment) => payment.method === "Cash")
    .reduce((sum, payment) => sum + Number(payment.amount), 0));
  const gcashOverpayment = gcashPaid > total;
  const remainingBalance = roundCurrency(Math.max(0, total - totalPaid));
  const cashChange = !gcashOverpayment && cashPaid > 0
    ? roundCurrency(Math.max(0, totalPaid - total))
    : 0;
  const paymentStatus = totalPaid <= 0
    ? "Unpaid"
    : totalPaid >= total
      ? "Fully Paid"
      : "Partially Paid";
  return {
    totalPaid,
    gcashPaid,
    cashPaid,
    hasCashPayment: cashPaid > 0,
    remainingBalance,
    cashChange,
    paymentStatus,
    invalidEntry,
    gcashOverpayment,
  };
}

function updatePaymentSummary() {
  const statusElement = document.querySelector("#payment-status");
  if (!statusElement) return;
  const total = cartTotals().total;
  const payment = calculatePaymentSummary(total);
  document.querySelector("#amount-paid").textContent = money(payment.totalPaid);
  document.querySelector("#remaining-balance").textContent = money(payment.remainingBalance);
  document.querySelector("#cash-change").textContent = money(payment.cashChange);
  document.querySelector("#cash-change-summary").hidden = !payment.hasCashPayment;
  statusElement.textContent = payment.paymentStatus;
  statusElement.className = `payment-status ${payment.paymentStatus.toLowerCase().replace(" ", "-")}`;

  const message = document.querySelector("#payment-validation-message");
  if (message) {
    message.textContent = payment.invalidEntry
      ? "Each payment must have a positive amount. Complete or remove empty payment rows."
      : payment.gcashOverpayment
        ? "GCash payments cannot exceed the order total; use cash for any change due."
        : "";
  }
}

function updateExpectedCompletionField() {
  const isAdvance = document.querySelector("#order-type").value === "Advance";
  const dateField = document.querySelector("#expected-date-field");
  const dateInput = document.querySelector("#expected-completion-date");
  dateField.hidden = !isAdvance;
  dateInput.required = isAdvance;
}

function resetCheckoutDetails() {
  paymentEntries = [];
  activePaymentMethod = "Cash";
  checkoutMetadata.customerName = "";
  checkoutMetadata.orderType = "Regular";
  checkoutMetadata.expectedCompletionDate = "";
  checkoutMetadata.orderNotes = "";
  const customerInput = document.querySelector("#customer-name");
  if (customerInput) customerInput.value = "";
  const orderTypeInput = document.querySelector("#order-type");
  if (orderTypeInput) orderTypeInput.value = "Regular";
  const dateInput = document.querySelector("#expected-completion-date");
  if (dateInput) dateInput.value = "";
  const notesInput = document.querySelector("#order-notes");
  if (notesInput) notesInput.value = "";
  if (orderTypeInput) updateExpectedCompletionField();
  renderPaymentMethodButtons();
  renderPaymentEntries();
}

function dateValue(value) {
  if (value instanceof Date) return value;
  if (value && typeof value.toDate === "function") return value.toDate();
  if (typeof value === "string" && value) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

function formatDateTime(value) {
  const date = dateValue(value);
  return date ? dateTimeFormatter.format(date) : "—";
}

function formatDate(value) {
  const date = dateValue(value);
  return date ? dateFormatter.format(date) : "—";
}

function orderItemSummary(order) {
  if (!Array.isArray(order.items)) return order.legacyItems || "—";
  return order.items.map((item) =>
    `${item.name} (${item.description}) × ${item.quantity} ${item.unit}`).join("; ") || "—";
}

function orderBalance(order) {
  return Number.isFinite(order.remainingBalance)
    ? Math.max(0, order.remainingBalance)
    : Math.max(0, order.total - (Number(order.totalPaid) || 0));
}

function inferredPaymentStatus(order) {
  if (order.paymentStatus) return order.paymentStatus;
  const paid = Number(order.totalPaid) || 0;
  if (paid <= 0) return "Unpaid";
  return paid >= order.total ? "Fully Paid" : "Partially Paid";
}

function renderOrderRows() {
  const rows = document.querySelector("#orders-rows");
  if (!rows) return;
  const search = document.querySelector("#orders-search").value.trim().toLowerCase();
  const status = document.querySelector("#orders-status").value;
  const visible = orders.filter((order) =>
    (status === "All" || order.status === status) &&
    `${order.orderNumber} ${order.customerName} ${orderItemSummary(order)} ${order.orderType}`.toLowerCase().includes(search)
  );
  rows.innerHTML = visible.length
    ? visible.map((order) => `
      <tr>
        <td class="table-main">${escapeHtml(order.orderNumber)}</td>
        <td>${escapeHtml(order.customerName)}</td>
        <td class="order-items-cell">${escapeHtml(orderItemSummary(order))}</td>
        <td>${money(order.total)}<small class="order-subvalue">Paid ${money(Number(order.totalPaid) || 0)} · Due ${money(orderBalance(order))}</small></td>
        <td><span class="order-type-badge ${order.orderType === "Advance" ? "advance" : ""}">${escapeHtml(order.orderType)}</span>${order.expectedCompletionDate ? `<small class="order-subvalue">${escapeHtml(formatDate(order.expectedCompletionDate))}</small>` : ""}</td>
        <td><span class="payment-status ${inferredPaymentStatus(order).toLowerCase().replace(" ", "-")}">${escapeHtml(inferredPaymentStatus(order))}</span></td>
        <td><select class="order-status-select status-${order.status.toLowerCase().replace(/[^a-z]+/g, "-")}" data-action="update-order-status" data-id="${escapeHtml(order.id)}" aria-label="Update status for ${escapeHtml(order.orderNumber)}">${orderStatuses.map((value) => `<option value="${value}"${value === order.status ? " selected" : ""}>${value}</option>`).join("")}</select><small class="order-subvalue">${escapeHtml(formatDateTime(order.statusUpdatedAt))}</small></td>
        <td><button type="button" class="secondary-button order-details-button" data-action="view-order" data-id="${escapeHtml(order.id)}">Details</button></td>
      </tr>`).join("")
    : '<tr><td colspan="8" class="empty-message">No matching orders</td></tr>';
}

function renderOrders() {
  appContent.className = "page";
  appContent.innerHTML = `
    <div class="page-toolbar">
      <div class="page-actions">
        <input id="orders-search" class="page-search" type="search" placeholder="Search orders" aria-label="Search orders">
        <select id="orders-status" class="page-select" aria-label="Filter orders by status"><option>All</option>${orderStatuses.map((status) => `<option>${status}</option>`).join("")}</select>
      </div>
      <button type="button" class="primary-button" data-action="new-order">+ New Order</button>
    </div>
    <div class="panel">
      <div class="panel-header"><h3>Recent orders</h3></div>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>Order</th><th>Customer</th><th>Items / specifications</th><th>Total / payment</th><th>Order type</th><th>Payment status</th><th>Order status</th><th>Details</th></tr></thead>
        <tbody id="orders-rows"></tbody>
      </table></div>
    </div>`;
  renderOrderRows();
}

function renderOrderDetails(order, payments) {
  const items = Array.isArray(order.items)
    ? order.items.map((item) => `
      <div class="order-detail-item">
        <div><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.description || "No specifications")}</small></div>
        <span>${item.quantity} ${escapeHtml(item.unit)} × ${money(item.unitPrice)}</span>
        <b>${money(Number.isFinite(item.subtotal) ? item.subtotal : item.unitPrice * item.quantity)}</b>
      </div>`).join("")
    : `<p>${escapeHtml(order.legacyItems || "No item details available.")}</p>`;
  const paymentRows = payments.length
    ? payments.map((payment) => `
      <div class="order-detail-payment">
        <span class="payment-method-label ${payment.method === "GCash" ? "gcash" : "cash"}">${escapeHtml(payment.method)}</span>
        <strong>${money(payment.amount)}</strong>
        <small>${payment.referenceNumber ? `Ref: ${escapeHtml(payment.referenceNumber)}` : "No reference number"}</small>
        <small>${escapeHtml(formatDateTime(payment.createdAt))}</small>
      </div>`).join("")
    : '<p class="payment-empty">No payments recorded.</p>';
  document.querySelector("#order-details-title").textContent = `Order ${order.orderNumber}`;
  document.querySelector("#order-details-content").innerHTML = `
    <div class="order-detail-summary">
      <div><small>Customer</small><strong>${escapeHtml(order.customerName)}</strong></div>
      <div><small>Order type</small><strong>${escapeHtml(order.orderType)}</strong></div>
      <div><small>Order status</small><strong>${escapeHtml(order.status)}</strong></div>
      <div><small>Payment status</small><strong>${escapeHtml(inferredPaymentStatus(order))}</strong></div>
      <div><small>Created</small><strong>${escapeHtml(formatDateTime(order.createdAt))}</strong></div>
      <div><small>Last status update</small><strong>${escapeHtml(formatDateTime(order.statusUpdatedAt))}</strong></div>
      ${order.expectedCompletionDate ? `<div><small>Expected completion</small><strong>${escapeHtml(formatDate(order.expectedCompletionDate))}</strong></div>` : ""}
    </div>
    ${order.notes ? `<h3 class="order-detail-heading">Order notes</h3><p class="order-detail-notes">${escapeHtml(order.notes)}</p>` : ""}
    <h3 class="order-detail-heading">Products</h3>
    <div class="order-detail-items">${items}</div>
    <h3 class="order-detail-heading">Payments</h3>
    <div class="order-detail-payments">${paymentRows}</div>
    <div class="order-detail-totals">
      <div><span>Order total</span><strong>${money(order.total)}</strong></div>
      <div><span>Total paid</span><strong>${money(Number(order.totalPaid) || 0)}</strong></div>
      <div><span>Remaining balance</span><strong>${money(orderBalance(order))}</strong></div>
      <div><span>Cash change</span><strong>${money(Number(order.cashChange) || 0)}</strong></div>
    </div>`;
}

async function openOrderDetails(orderId) {
  const order = orders.find((item) => item.id === orderId);
  if (!order) {
    showToast("This order is no longer available.");
    return;
  }
  const requestId = ++orderDetailsRequest;
  const dialog = document.querySelector("#order-details-dialog");
  document.querySelector("#order-details-content").innerHTML = '<p class="payment-empty">Loading order details…</p>';
  dialog.showModal();
  try {
    const snapshot = await getDocs(collection(db, "orders", orderId, "payments"));
    if (requestId !== orderDetailsRequest) return;
    renderOrderDetails(order, snapshot.docs.map((paymentDoc) => paymentDoc.data()));
  } catch (error) {
    if (requestId !== orderDetailsRequest) return;
    console.error("Could not load order payment details", error);
    document.querySelector("#order-details-content").innerHTML =
      `<p class="order-load-error">Could not load payment details: ${escapeHtml(error.message)}</p>`;
    showToast("Could not load the order's payment details.");
  }
}

async function updateOrderStatus(orderId, status) {
  const order = orders.find((item) => item.id === orderId);
  if (!order || !orderStatuses.includes(status)) {
    renderOrderRows();
    showToast("Select a valid order status.");
    return;
  }
  const previousStatus = order.status;
  const previousUpdate = order.statusUpdatedAt;
  order.status = status;
  order.statusUpdatedAt = new Date();
  renderOrderRows();
  try {
    await updateDoc(doc(db, "orders", orderId), {
      status,
      statusUpdatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    showToast(`${order.orderNumber} status updated to ${status}.`);
  } catch (error) {
    order.status = previousStatus;
    order.statusUpdatedAt = previousUpdate;
    renderOrderRows();
    reportFirebaseError("Could not update order status", error);
  }
}

function renderProductRows() {
  const searchInput = document.querySelector("#products-search");
  const categoryFilter = document.querySelector("#products-category");
  const rows = document.querySelector("#products-rows");
  if (!searchInput || !categoryFilter || !rows) return;
  document.querySelector("#product-count").textContent = `${products.length} products`;
  const search = searchInput.value.trim().toLowerCase();
  const category = categoryFilter.value;
  const visible = products.filter((product) =>
    (category === "All" || product.category === category) &&
    `${product.name} ${product.category} ${productDetails(product)}`.toLowerCase().includes(search)
  );
  rows.innerHTML = visible.length
    ? visible.map((product) => `<tr>
        <td class="table-main"><span class="product-table-art">${productIcon(product.category)}</span>${escapeHtml(product.name)}</td>
        <td>${escapeHtml(product.category)}</td>
        <td>${escapeHtml(productDetails(product) || "—")}</td>
        <td>${money(product.price)}</td>
        <td>${escapeHtml(product.unit)}</td>
        <td class="product-actions">
          <button type="button" class="secondary-button" data-action="edit-product" data-id="${escapeHtml(product.id)}">Edit</button>
          <button type="button" class="delete-button" data-action="delete-product" data-id="${escapeHtml(product.id)}" aria-label="Delete ${escapeHtml(product.name)}">Delete</button>
        </td>
      </tr>`).join("")
    : '<tr><td colspan="6" class="empty-message">No matching products</td></tr>';
}

function renderProductsPage() {
  appContent.className = "page";
  appContent.innerHTML = `
    <div class="page-toolbar">
      <div class="page-actions">
        <input id="products-search" class="page-search" type="search" placeholder="Search products" aria-label="Search products">
        <select id="products-category" class="page-select" aria-label="Filter products by category">
          <option>All</option><option>Printing</option><option>Book Binding</option><option>Tarpaulin</option><option>Other</option>
        </select>
      </div>
      <button type="button" class="primary-button" data-action="new-product">+ Add Product</button>
    </div>
    <form id="product-form" class="inline-create-form" hidden>
      <h3 id="product-form-title">Add product</h3>
      <label>Service name<input name="name" required maxlength="80"></label>
      <label>Service type
        <select id="product-category" name="category">
          <option>Printing</option><option>Book Binding</option><option>Tarpaulin</option><option>Other</option>
        </select>
      </label>
      <label>Price per unit (PHP)<input name="price" type="number" min="0.01" step="0.01" required></label>
      <label>Unit<input name="unit" list="product-units" value="page" placeholder="page, set, piece..." required maxlength="24"></label>
      <datalist id="product-units"><option value="page"><option value="set"><option value="book"><option value="piece"><option value="sq. ft."><option value="sq. m."></datalist>
      <div id="printing-options" class="product-option-group" data-for="Printing">
        <label>Paper size<input name="size" list="paper-sizes" placeholder="Short, Long, A4, custom..." maxlength="40"></label>
        <datalist id="paper-sizes"><option value="Short"><option value="Long"><option value="A4"></datalist>
        <label>Color<select name="colorMode"><option value="">Not specified</option><option>Black &amp; White</option><option>Color</option></select></label>
        <label>Paper type<input name="paperType" list="paper-types" placeholder="Bond paper, photo paper, vellum..." maxlength="60"></label>
        <datalist id="paper-types"><option value="Normal bond paper"><option value="Photo paper"><option value="Vellum"></datalist>
      </div>
      <div id="binding-options" class="product-option-group" data-for="Book Binding" hidden>
        <label>Binding type<input name="bindingType" placeholder="Thermal, spiral, hardcover..." maxlength="60"></label>
      </div>
      <div id="tarpaulin-options" class="product-option-group" data-for="Tarpaulin" hidden>
        <label>Dimensions<input name="dimensions" placeholder="e.g. 2 × 3 ft, custom..." maxlength="60"></label>
      </div>
      <div id="other-options" class="product-option-group" data-for="Other" hidden>
        <label>Details<input name="details" placeholder="Describe this service..." maxlength="100"></label>
      </div>
      <div class="form-actions"><button class="secondary-button" type="button" data-action="cancel-product-form">Cancel</button><button class="primary-button" type="submit">Save product</button></div>
    </form>
    <div class="panel">
      <div class="panel-header"><h3>Product inventory</h3><span id="product-count">${products.length} products</span></div>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>Service</th><th>Type</th><th>Options</th><th>Price (PHP)</th><th>Unit</th><th>Actions</th></tr></thead>
        <tbody id="products-rows"></tbody>
      </table></div>
    </div>`;
  updateProductOptionGroups();
  renderProductRows();
}

function renderCustomerRows() {
  const search = document.querySelector("#customers-search").value.trim().toLowerCase();
  const visible = customers.filter((customer) =>
    `${customer.name} ${customer.email}`.toLowerCase().includes(search)
  );
  document.querySelector("#customers-rows").innerHTML = visible.length
    ? visible.map((customer) => `<tr><td><div class="customer-cell"><div class="customer-avatar">${escapeHtml(customer.initials)}</div><strong>${escapeHtml(customer.name)}</strong></div></td><td>${escapeHtml(customer.email)}</td><td>${customer.orders}</td><td>${money(customer.spent)}</td><td>${escapeHtml(customer.lastVisit)}</td></tr>`).join("")
    : '<tr><td colspan="5" class="empty-message">No matching customers</td></tr>';
}

function renderCustomers() {
  appContent.className = "page";
  appContent.innerHTML = `
    <div class="page-toolbar">
      <div class="page-actions"><input id="customers-search" class="page-search" type="search" placeholder="Search customers" aria-label="Search customers"></div>
      <button type="button" class="primary-button" data-action="toggle-customer-form">+ Add Customer</button>
    </div>
    <form id="customer-form" class="inline-create-form" hidden>
      <label>Customer name<input name="name" required maxlength="80"></label>
      <label>Email address<input name="email" type="email" required maxlength="120"></label>
      <button class="primary-button" type="submit">Save customer</button>
    </form>
    <div class="panel">
      <div class="panel-header"><h3>Customers</h3><span>${customers.length} customers</span></div>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>Customer</th><th>Email</th><th>Orders</th><th>Total spent</th><th>Last visit</th></tr></thead>
        <tbody id="customers-rows"></tbody>
      </table></div>
    </div>`;
  renderCustomerRows();
}

function renderReports() {
  appContent.className = "page";
  appContent.innerHTML = `
    <div class="metric-grid">
      <div class="metric-card"><span>Gross sales</span><strong>${money(12842)}</strong><small>↑ 8.2% this week</small></div>
      <div class="metric-card"><span>Orders</span><strong>486</strong><small>↑ 5.4% this week</small></div>
      <div class="metric-card"><span>Average order</span><strong>${money(26.42)}</strong><small>↑ 2.1% this week</small></div>
      <div class="metric-card"><span>Customers</span><strong>312</strong><small>↑ 12.8% this week</small></div>
    </div>
    <div class="report-layout">
      <div class="panel chart-panel">
        <div class="panel-header chart-header"><h3>Sales overview</h3><select class="page-select" aria-label="Report period"><option>This week</option><option>This month</option><option>This year</option></select></div>
        <div class="chart-bars">${[52, 68, 46, 82, 76, 92, 64].map((height, index) => `<div class="bar-wrap"><div class="bar" style="height:${height}%"></div><small>${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][index]}</small></div>`).join("")}</div>
      </div>
      <div class="panel">
        <div class="panel-header"><h3>Sales by category</h3></div>
        <div class="category-list">${[["Printing", 82, 4890], ["Book Binding", 68, 3420], ["Tarpaulin", 54, 2380], ["Other", 38, 1152]].map(([name, width, amount]) => `<div class="category-row"><span>${name}</span><div class="category-track"><span style="width:${width}%"></span></div><strong>${money(amount)}</strong></div>`).join("")}</div>
      </div>
    </div>`;
}

const settingsSections = {
  "Store details": `<div class="form-grid">
    <div class="form-field full"><label for="store-name">Store name</label><input id="store-name" value="Print Shop"></div>
    <div class="form-field"><label for="store-email">Email address</label><input id="store-email" type="email" value="printshop@example.com"></div>
    <div class="form-field"><label for="store-phone">Phone number</label><input id="store-phone" type="tel" value="+63"></div>
    <div class="form-field full"><label for="store-address">Address</label><input id="store-address" value="Philippines"></div>
    <div class="form-field"><label for="store-currency">Currency</label><select id="store-currency"><option>PHP - Philippine Peso</option></select></div>
    <div class="form-field"><label for="store-timezone">Timezone</label><select id="store-timezone"><option>Philippine Time (PHT)</option></select></div>
  </div>`,
  "Payment methods": `<p class="settings-description">Payment methods currently available at checkout.</p><label class="setting-check"><input type="checkbox" checked> Cash</label><label class="setting-check"><input type="checkbox" checked> GCash</label>`,
  "Tax settings": `<div class="form-field"><label for="tax-rate">Sales tax rate (%)</label><input id="tax-rate" type="number" min="0" max="100" step="0.01" value="8"></div>`,
  Receipts: `<label class="setting-check"><input type="checkbox" checked> Print receipt after each sale</label><div class="form-field"><label for="receipt-footer">Receipt footer</label><input id="receipt-footer" value="Thank you for shopping with us!"></div>`,
  "Team members": `<p class="settings-description">Manage staff accounts in Firebase Authentication and grant access with an active document in the staff collection.</p>`,
};

function renderSettings(section = "Store details") {
  appContent.className = "page";
  appContent.innerHTML = `
    <div class="settings-layout">
      <div class="panel settings-menu" role="tablist" aria-label="Settings">
        ${Object.keys(settingsSections).map((name) => `<button type="button" role="tab" aria-selected="${name === section}" class="${name === section ? "active" : ""}" data-settings-section="${escapeHtml(name)}">${escapeHtml(name)}</button>`).join("")}
      </div>
      <form class="panel settings-form">
        <h3>${escapeHtml(section)}</h3>
        ${settingsSections[section]}
        <div class="form-actions"><button class="secondary-button" type="reset">Reset</button><button class="primary-button" type="submit">Save changes</button></div>
      </form>
    </div>`;
}

function serviceSelect(name, label, options, selected) {
  const optionMarkup = options.map(([value, text]) =>
    `<option value="${value}"${selected === value ? " selected" : ""}>${text}</option>`
  ).join("");
  return `<label>${label}<select name="${name}" required>${optionMarkup}</select></label>`;
}

function serviceNumber(name, label, value, step = "1", minimum = step === "1" ? "1" : "0.1") {
  return `<label>${label}<input name="${name}" type="number" min="${minimum}" step="${step}" value="${escapeHtml(value)}" required></label>`;
}

class ServiceFormValidationError extends Error {}
class TransactionValidationError extends Error {}

function renderServiceFields(serviceId, config) {
  const quantityLabel = {
    paper: "Quantity (pages)",
    photo: "Quantity (sets)",
    xerox: "Quantity (pages)",
    tarpaulin: "Quantity (tarpaulins)",
    bookbinding: "Quantity (books)",
  }[serviceId];
  const quantityField = serviceNumber("quantity", quantityLabel, config.quantity);

  if (serviceId === "paper") {
    return quantityField +
      serviceSelect("paperSize", "Paper size", [["short", "Short — ₱3 per page"], ["long", "Long — ₱5 per page"]], config.paperSize) +
      serviceSelect("printColor", "Print color", [["bw", "Black and White — no extra charge"], ["colored", "Colored — +₱5 per page"]], config.printColor) +
      serviceSelect("paperType", "Paper type", [["bond", "Bond Paper — no extra charge"], ["vellum", "Vellum — +₱5 per page"], ["photo", "Photo Paper — +₱10 per page"]], config.paperType);
  }
  if (serviceId === "photo") {
    return quantityField +
      serviceSelect("photoPackage", "Photo package", [["set-1", "Set 1 — ₱50 per set"], ["set-2", "Set 2 — ₱50 per set"], ["set-3", "Set 3 — ₱50 per set"]], config.photoPackage);
  }
  if (serviceId === "xerox") {
    return quantityField +
      serviceSelect("paperSize", "Paper size", [["short", "Short — ₱2 per page"], ["long", "Long — ₱3 per page"]], config.paperSize) +
      serviceSelect("printColor", "Print color", [["bw", "Black and White — no extra charge"], ["colored", "Colored — +₱3 per page"]], config.printColor);
  }
  if (serviceId === "bookbinding") {
    const coverOptions = config.bindingType === "hardcopy"
      ? [["colored-paper", "Colored Paper"], ["gold-embossed", "Gold Embossed"], ["printed-cover", "Printed Cover"]]
      : [["printed-cover", "Printed Cover"], ["transparent-cover", "Transparent Cover"]];
    return quantityField +
      serviceSelect("bindingType", "Binding type", [["hardcopy", "Hardcopy — ₱150"], ["softcopy", "Softcopy — ₱100"]], config.bindingType) +
      serviceSelect("coverType", "Cover type", coverOptions, config.coverType) +
      serviceSelect("pageType", "Page type", [["bond", "Bond Paper"], ["vellum", "Vellum"]], config.pageType) +
      serviceSelect("pageSize", "Page size", [["short", "Short"], ["long", "Long"]], config.pageSize) +
      serviceNumber("pages", "Number of pages inside the book", config.pages) +
      serviceSelect("printingOption", "Printing option", [["with-printing", "With Printing"], ["binding-only", "Without Printing (Binding Only)"]], config.printingOption) +
      serviceSelect("hasNotes", "Notes page", [["no", "No notes page"], ["yes", "Yes, include notes pages"]], config.hasNotes) +
      `<label class="notes-pages-field" ${config.hasNotes === "yes" ? "" : "hidden"}>Number of notes pages<input name="notesPages" type="number" min="1" step="1" value="${escapeHtml(config.notesPages)}"${config.hasNotes === "yes" ? " required" : " disabled"}></label>` +
      serviceSelect("rushOrder", "Rush order", [["no", "No — no extra charge"], ["yes", "Yes — +₱100"]], config.rushOrder);
  }
  return quantityField +
    serviceNumber("length", "Length (feet)", config.length, "any") +
    serviceNumber("width", "Width (feet)", config.width, "any") +
    serviceSelect("customDesign", "Custom design", [["no", "No — no extra charge"], ["yes", "Yes — +₱100 per tarpaulin"]], config.customDesign);
}

function readServiceConfiguration(form, serviceId) {
  const value = (name) => form.elements.namedItem(name).value;
  const quantity = Number(value("quantity"));
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    throw new ServiceFormValidationError("Quantity must be a whole number greater than zero.");
  }
  const config = { quantity };

  if (serviceId === "paper" || serviceId === "xerox") {
    config.paperSize = value("paperSize");
    config.printColor = value("printColor");
    if (!["short", "long"].includes(config.paperSize) || !["bw", "colored"].includes(config.printColor)) {
      throw new ServiceFormValidationError("Select a valid paper size and print color.");
    }
  }
  if (serviceId === "paper") {
    config.paperType = value("paperType");
    if (!["bond", "vellum", "photo"].includes(config.paperType)) {
      throw new ServiceFormValidationError("Select a valid paper type.");
    }
  } else if (serviceId === "photo") {
    config.photoPackage = value("photoPackage");
    if (!["set-1", "set-2", "set-3"].includes(config.photoPackage)) {
      throw new ServiceFormValidationError("Select a valid photo package.");
    }
  } else if (serviceId === "bookbinding") {
    config.bindingType = value("bindingType");
    config.coverType = value("coverType");
    config.pageType = value("pageType");
    config.pageSize = value("pageSize");
    config.pages = Number(value("pages"));
    config.printingOption = value("printingOption");
    config.hasNotes = value("hasNotes");
    config.notesPages = config.hasNotes === "yes" ? Number(value("notesPages")) : 0;
    config.rushOrder = value("rushOrder");
    const coverTypes = config.bindingType === "hardcopy"
      ? ["colored-paper", "gold-embossed", "printed-cover"]
      : ["printed-cover", "transparent-cover"];
    if (!["hardcopy", "softcopy"].includes(config.bindingType) || !coverTypes.includes(config.coverType)) {
      throw new ServiceFormValidationError("Select a valid binding and cover type.");
    }
    if (!["bond", "vellum"].includes(config.pageType) || !["short", "long"].includes(config.pageSize)) {
      throw new ServiceFormValidationError("Select a valid page type and page size.");
    }
    if (!Number.isSafeInteger(config.pages) || config.pages < 1) {
      throw new ServiceFormValidationError("Enter a whole number of pages greater than zero.");
    }
    if (!["with-printing", "binding-only"].includes(config.printingOption)) {
      throw new ServiceFormValidationError("Select a valid printing option.");
    }
    if (!["yes", "no"].includes(config.hasNotes) ||
      (config.hasNotes === "yes" && (!Number.isSafeInteger(config.notesPages) || config.notesPages < 1))) {
      throw new ServiceFormValidationError("Enter a valid number of notes pages.");
    }
    if (!["yes", "no"].includes(config.rushOrder)) {
      throw new ServiceFormValidationError("Select whether this is a rush order.");
    }
  } else if (serviceId === "tarpaulin") {
    config.length = Number(value("length"));
    config.width = Number(value("width"));
    config.customDesign = value("customDesign");
    if (!Number.isFinite(config.length) || config.length <= 0 || !Number.isFinite(config.width) || config.width <= 0) {
      throw new ServiceFormValidationError("Enter a length and width greater than zero.");
    }
    if (!["yes", "no"].includes(config.customDesign)) {
      throw new ServiceFormValidationError("Select whether the tarpaulin needs a custom design.");
    }
  }
  return config;
}

function calculateServicePrice(serviceId, config) {
  let unitPrice;
  let fixedFee = 0;
  let description;
  let breakdown;
  if (serviceId === "paper") {
    const sizePrice = servicePrices.paper.size[config.paperSize];
    const colorPrice = servicePrices.paper.color[config.printColor];
    const paperTypePrice = servicePrices.paper.paperType[config.paperType];
    unitPrice = sizePrice + colorPrice + paperTypePrice;
    description = `${config.paperSize === "short" ? "Short" : "Long"} · ${config.printColor === "bw" ? "Black and White" : "Colored"} · ${{
      bond: "Bond Paper", vellum: "Vellum", photo: "Photo Paper",
    }[config.paperType]}`;
    breakdown = `${money(sizePrice)} size + ${money(colorPrice)} color + ${money(paperTypePrice)} paper type per page`;
  } else if (serviceId === "photo") {
    unitPrice = servicePrices.photo.package;
    description = `Set ${config.photoPackage.slice(-1)}`;
    breakdown = `${money(unitPrice)} per set`;
  } else if (serviceId === "xerox") {
    const sizePrice = servicePrices.xerox.size[config.paperSize];
    const colorPrice = servicePrices.xerox.color[config.printColor];
    unitPrice = sizePrice + colorPrice;
    description = `${config.paperSize === "short" ? "Short" : "Long"} · ${config.printColor === "bw" ? "Black and White" : "Colored"}`;
    breakdown = `${money(sizePrice)} size + ${money(colorPrice)} color per page`;
  } else if (serviceId === "bookbinding") {
    const bindingPrice = servicePrices.bookbinding.binding[config.bindingType];
    const rushFee = config.rushOrder === "yes" ? servicePrices.bookbinding.rush : 0;
    const pageSizePrice = servicePrices.paper.size[config.pageSize];
    const pageTypePrice = servicePrices.paper.paperType[config.pageType === "vellum" ? "vellum" : "bond"];
    const printingCharges = config.printingOption === "with-printing"
      ? config.pages * (pageSizePrice + pageTypePrice)
      : 0;
    unitPrice = bindingPrice + printingCharges;
    fixedFee = rushFee;
    const bindingName = config.bindingType === "hardcopy" ? "Hardcopy" : "Softcopy";
    const coverName = {
      "colored-paper": "Colored Paper",
      "gold-embossed": "Gold Embossed",
      "printed-cover": "Printed Cover",
      "transparent-cover": "Transparent Cover",
    }[config.coverType];
    description = `${bindingName} · ${coverName} · ${config.pageType === "bond" ? "Bond Paper" : "Vellum"} · ${config.pageSize === "short" ? "Short" : "Long"} · ${config.pages} pages · ${config.printingOption === "with-printing" ? "With Printing" : "Binding Only"} · ${config.hasNotes === "yes" ? `${config.notesPages} notes pages` : "No notes pages"} · ${config.rushOrder === "yes" ? "Rush" : "Standard"}`;
    breakdown = `${money(bindingPrice)} binding + ${money(rushFee)} rush fee per order + ${money(printingCharges)} printing per book`;
  } else {
    const designFee = config.customDesign === "yes" ? servicePrices.tarpaulin.customDesign : 0;
    unitPrice = (config.length * config.width * servicePrices.tarpaulin.perSquareFoot) + designFee;
    unitPrice = roundCurrency(unitPrice);
    description = `${config.length} × ${config.width} ft · ${config.customDesign === "yes" ? "Custom design" : "No custom design"}`;
    breakdown = `(${config.length} ft × ${config.width} ft × ₱50) + ${money(designFee)} design fee per tarpaulin`;
  }

  const total = lineSubtotal({ unitPrice, quantity: config.quantity, fixedFee });
  return { unitPrice, fixedFee, total, description, breakdown };
}

function updateServicePricePreview(form) {
  const serviceId = form.dataset.serviceId;
  try {
    const config = readServiceConfiguration(form, serviceId);
    const pricing = calculateServicePrice(serviceId, config);
    document.querySelector("#service-unit-price").textContent = money(pricing.unitPrice);
    document.querySelector("#service-item-total").textContent = money(pricing.total);
    document.querySelector("#service-price-breakdown").textContent = pricing.breakdown;
    form.querySelector('[type="submit"]').disabled = false;
  } catch (error) {
    if (!(error instanceof ServiceFormValidationError)) throw error;
    document.querySelector("#service-unit-price").textContent = "—";
    document.querySelector("#service-item-total").textContent = "—";
    document.querySelector("#service-price-breakdown").textContent = "Complete the required fields to calculate this item.";
    form.querySelector('[type="submit"]').disabled = true;
  }
}

function updateBookbindingConditionalFields(form) {
  const bindingType = form.elements.namedItem("bindingType").value;
  const coverField = form.elements.namedItem("coverType");
  const coverOptions = bindingType === "hardcopy"
    ? [["colored-paper", "Colored Paper"], ["gold-embossed", "Gold Embossed"], ["printed-cover", "Printed Cover"]]
    : [["printed-cover", "Printed Cover"], ["transparent-cover", "Transparent Cover"]];
  const selectedCover = coverOptions.some(([value]) => value === coverField.value)
    ? coverField.value
    : coverOptions[0][0];
  coverField.innerHTML = coverOptions.map(([value, label]) =>
    `<option value="${value}"${value === selectedCover ? " selected" : ""}>${label}</option>`
  ).join("");

  const hasNotes = form.elements.namedItem("hasNotes").value === "yes";
  const notesField = form.querySelector(".notes-pages-field");
  const notesInput = form.elements.namedItem("notesPages");
  notesField.hidden = !hasNotes;
  notesInput.disabled = !hasNotes;
  notesInput.required = hasNotes;
  if (!hasNotes) notesInput.value = "0";
}

function openServiceDialog(serviceId, lineKey = null) {
  const service = checkoutServices.find((item) => item.id === serviceId);
  if (!service) return;
  const line = lineKey ? cart.get(lineKey) : null;
  const defaults = {
    paper: { quantity: 1, paperSize: "short", printColor: "bw", paperType: "bond" },
    photo: { quantity: 1, photoPackage: "set-1" },
    xerox: { quantity: 1, paperSize: "short", printColor: "bw" },
    tarpaulin: { quantity: 1, length: 1, width: 1, customDesign: "no" },
    bookbinding: {
      quantity: 1,
      bindingType: "hardcopy",
      coverType: "colored-paper",
      pageType: "bond",
      pageSize: "short",
      pages: "",
      printingOption: "with-printing",
      hasNotes: "no",
      notesPages: 0,
      rushOrder: "no",
    },
  };
  const config = { ...defaults[serviceId], ...(line ? line.configuration : {}) };
  const form = document.querySelector("#service-form");
  form.reset();
  form.dataset.serviceId = serviceId;
  if (lineKey) form.dataset.lineKey = lineKey;
  else delete form.dataset.lineKey;
  document.querySelector("#service-dialog-title").textContent = line ? `Edit ${service.name}` : `Configure ${service.name}`;
  document.querySelector("#service-dialog-subtitle").textContent = line ? "Update the item specifications and quantity." : "Enter the customer's requested specifications.";
  document.querySelector("#service-form-fields").innerHTML = renderServiceFields(serviceId, config);
  if (serviceId === "bookbinding") updateBookbindingConditionalFields(form);
  form.querySelector('[type="submit"]').textContent = line ? "Save changes" : "Submit";
  updateServicePricePreview(form);
  document.querySelector("#service-dialog").showModal();
  form.elements.namedItem("quantity").focus();
}

function submitServiceForm(form) {
  const serviceId = form.dataset.serviceId;
  const service = checkoutServices.find((item) => item.id === serviceId);
  if (!service) {
    showToast("Select a valid printing service.");
    return;
  }
  try {
    const configuration = readServiceConfiguration(form, serviceId);
    const pricing = calculateServicePrice(serviceId, configuration);
    const key = form.dataset.lineKey || `service-${Date.now()}-${++quoteNumber}`;
    cart.set(key, {
      key,
      serviceId,
      name: service.name,
      category: service.category,
      description: pricing.description,
      unit: service.unit,
      quantity: configuration.quantity,
      unitPrice: pricing.unitPrice,
      fixedFee: pricing.fixedFee,
      configuration,
      quote: true,
    });
    document.querySelector("#service-dialog").close();
    renderCart();
    showToast(`${service.name} ${form.dataset.lineKey ? "updated" : "added"} · ${money(pricing.total)}`);
  } catch (error) {
    if (error instanceof ServiceFormValidationError) {
      showToast(error.message);
    } else {
      console.error("Could not configure checkout service", error);
      showToast("Could not configure this service. Try again.");
    }
  }
}

function reportFirebaseError(action, error) {
  console.error(action, error);
  showToast(`${action}: ${error.message || "Firebase request failed"}`);
}

function updateProductOptionGroups(resetUnit = false) {
  const form = document.querySelector("#product-form");
  if (!form) return;
  const category = form.elements.namedItem("category").value;
  document.querySelectorAll(".product-option-group").forEach((group) => {
    const visible = group.dataset.for === category;
    group.hidden = !visible;
    group.querySelectorAll("input, select").forEach((field) => {
      field.disabled = !visible;
      if (!visible) field.value = "";
    });
  });
  if (resetUnit) {
    const defaultUnits = {
      Printing: "page",
      "Book Binding": "book",
      Tarpaulin: "piece",
      Other: "piece",
    };
    form.elements.namedItem("unit").value = defaultUnits[category];
  }
}

async function saveProduct(form) {
  const value = (name) => form.elements.namedItem(name).value.trim();
  const name = value("name");
  const category = value("category");
  const price = Number(value("price"));
  const unit = value("unit");
  if (
    !name ||
    !["Printing", "Book Binding", "Tarpaulin", "Other"].includes(category) ||
    !Number.isFinite(price) ||
    price <= 0 ||
    !unit ||
    unit.length > 24
  ) {
    showToast("Enter a service name, type, price, and unit");
    return;
  }

  const productId = form.dataset.productId;
  const existingProduct = productId ? products.find((item) => item.id === productId) : null;
  if (productId && !existingProduct) {
    showToast("This product is no longer available. Refresh the inventory and try again.");
    return;
  }
  const product = {
    name,
    category,
    price,
    unit,
    size: value("size"),
    colorMode: value("colorMode"),
    paperType: value("paperType"),
    bindingType: value("bindingType"),
    dimensions: value("dimensions"),
    details: value("details"),
    updatedAt: serverTimestamp(),
  };

  try {
    if (productId) {
      await setDoc(doc(db, "products", productId), {
        ...product,
        createdAt: existingProduct.createdAt || serverTimestamp(),
      });
    } else {
      await addDoc(collection(db, "products"), {
        ...product,
        createdAt: serverTimestamp(),
      });
    }
    form.reset();
    delete form.dataset.productId;
    form.hidden = true;
    document.querySelector("#product-form-title").textContent = "Add product";
    showToast(productId ? "Product updated" : "Product added");
  } catch (error) {
    reportFirebaseError("Could not save product", error);
  }
}

function openProductForm(product = null) {
  const form = document.querySelector("#product-form");
  form.reset();
  if (product) {
    form.dataset.productId = product.id;
    form.elements.namedItem("name").value = product.name;
    form.elements.namedItem("category").value = product.category;
    form.elements.namedItem("price").value = product.price;
    form.elements.namedItem("unit").value = product.unit;
    form.elements.namedItem("size").value = product.size;
    form.elements.namedItem("colorMode").value = product.colorMode;
    form.elements.namedItem("paperType").value = product.paperType;
    form.elements.namedItem("bindingType").value = product.bindingType;
    form.elements.namedItem("dimensions").value = product.dimensions;
    form.elements.namedItem("details").value = product.details;
    document.querySelector("#product-form-title").textContent = "Edit product";
  } else {
    delete form.dataset.productId;
    document.querySelector("#product-form-title").textContent = "Add product";
  }
  updateProductOptionGroups();
  form.hidden = false;
  form.elements.namedItem("name").focus();
}

async function deleteProduct(productId) {
  const product = products.find((item) => item.id === productId);
  if (!product || !window.confirm(`Delete "${product.name}"? This cannot be undone.`)) return;
  try {
    await deleteDoc(doc(db, "products", productId));
    showToast("Product deleted");
  } catch (error) {
    reportFirebaseError("Could not delete product", error);
  }
}

function addCustomer(form) {
  const values = new FormData(form);
  const name = String(values.get("name")).trim();
  const email = String(values.get("email")).trim();
  if (!name || !email) return;
  customers.push({
    initials: name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase(),
    name,
    email,
    orders: 0,
    spent: 0,
    lastVisit: "Never",
  });
  renderCustomers();
  showToast("Customer added");
}

async function completeSale() {
  const entries = [...cart.values()];
  if (isSavingOrder) return;
  if (!entries.length) {
    showToast("Add at least one service before saving the order.");
    return;
  }
  syncPaymentEntriesFromDOM();
  const totals = cartTotals(entries);
  const payment = calculatePaymentSummary(totals.total);
  const orderType = checkoutMetadata.orderType;
  const expectedCompletionDate = checkoutMetadata.expectedCompletionDate;

  if (orderType === "Advance" && (!expectedCompletionDate || expectedCompletionDate < localDateInputValue())) {
    showToast("Choose an expected completion date today or later for an advance order.");
    return;
  }
  if (payment.invalidEntry) {
    showToast("Complete or remove every payment row. Payment amounts must be greater than zero.");
    return;
  }
  if (payment.gcashOverpayment) {
    showToast("GCash payments cannot exceed the order total. Use cash for any change due.");
    return;
  }
  if (orderType === "Regular" && payment.paymentStatus !== "Fully Paid") {
    showToast("Regular orders must be fully paid. Select Advance Order for partial or unpaid orders.");
    return;
  }
  const user = auth.currentUser;
  if (!user) {
    showToast("Sign in with an authorized staff account to save this order.");
    return;
  }

  const orderRef = doc(collection(db, "orders"));
  const orderNumber = `PS-${localDateInputValue().replace(/-/g, "")}-${orderRef.id.slice(0, 6).toUpperCase()}`;
  const orderData = {
    orderNumber,
    customerName: checkoutMetadata.customerName.trim() || "Walk-in Customer",
    notes: checkoutMetadata.orderNotes.trim(),
    items: entries.map((line) => ({
      serviceId: line.serviceId,
      name: line.name,
      description: line.description,
      quantity: line.quantity,
      unit: line.unit,
      unitPrice: line.unitPrice,
      fixedFee: Number(line.fixedFee) || 0,
      subtotal: lineSubtotal(line),
      configuration: line.configuration,
    })),
    subtotal: totals.subtotal,
    tax: totals.tax,
    total: totals.total,
    totalPaid: payment.totalPaid,
    remainingBalance: payment.remainingBalance,
    cashChange: payment.cashChange,
    paymentStatus: payment.paymentStatus,
    orderType,
    expectedCompletionDate: orderType === "Advance" ? expectedCompletionDate : null,
    status: "Pending",
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    statusUpdatedAt: serverTimestamp(),
  };

  try {
    isSavingOrder = true;
    document.querySelector("#complete-transaction").disabled = true;
    const batch = writeBatch(db);
    batch.set(orderRef, orderData);
    paymentEntries.forEach((entry) => {
      const paymentRef = doc(collection(orderRef, "payments"));
      batch.set(paymentRef, {
        method: entry.method,
        amount: Number(entry.amount),
        referenceNumber: entry.method === "GCash" ? entry.referenceNumber.trim() : "",
        receivedBy: user.uid,
        createdAt: serverTimestamp(),
      });
    });
    await batch.commit();

    cart.clear();
    transactionDialog.close();
    resetCheckoutDetails();
    renderCart();
    showToast(`${orderNumber} saved successfully.`);
  } catch (error) {
    reportFirebaseError("Could not save the order", error);
  } finally {
    isSavingOrder = false;
    document.querySelector("#complete-transaction").disabled = false;
  }
}

function productFromSnapshot(documentSnapshot) {
  const data = documentSnapshot.data();
  const categories = ["Printing", "Book Binding", "Tarpaulin", "Other"];
  if (categories.includes(data.category) && typeof data.unit === "string") {
    const textFields = ["size", "colorMode", "paperType", "bindingType", "dimensions", "details"];
    if (
      typeof data.name !== "string" ||
      !data.name.trim() ||
      typeof data.price !== "number" ||
      !Number.isFinite(data.price) ||
      data.price <= 0 ||
      !data.unit.trim() ||
      data.unit.length > 24 ||
      textFields.some((field) => typeof data[field] !== "string")
    ) {
      throw new Error(`Invalid service data in Firestore document "${documentSnapshot.id}".`);
    }
    return { ...data, id: documentSnapshot.id };
  }

  const legacyCategories = ["Drinks", "Snacks", "Fresh", "Bakery"];
  if (
    legacyCategories.includes(data.category) &&
    typeof data.name === "string" &&
    typeof data.price === "number" &&
    Number.isFinite(data.price) &&
    data.price > 0
  ) {
    return {
      id: documentSnapshot.id,
      name: data.name,
      category: "Other",
      price: data.price,
      unit: "piece",
      size: "",
      colorMode: "",
      paperType: "",
      bindingType: "",
      dimensions: "",
      details: "Legacy catalog item — edit to set printing options",
      createdAt: data.createdAt || null,
      updatedAt: data.updatedAt || null,
    };
  }
  throw new Error(`Invalid service data in Firestore document "${documentSnapshot.id}".`);
}

function orderFromSnapshot(documentSnapshot) {
  const data = documentSnapshot.data();
  const total = Number.isFinite(data.total) ? data.total : data.orderTotal;
  if (!Number.isFinite(total) || total < 0) {
    throw new Error(`Invalid total in Firestore order "${documentSnapshot.id}".`);
  }
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items = rawItems.map((item) => {
    if (!item || typeof item.name !== "string" || !Number.isFinite(item.unitPrice) ||
      !Number.isFinite(item.quantity) || item.quantity < 1) {
      throw new Error(`Invalid item in Firestore order "${documentSnapshot.id}".`);
    }
    return {
      ...item,
      description: typeof item.description === "string" ? item.description : "",
      unit: typeof item.unit === "string" ? item.unit : "item",
      subtotal: Number.isFinite(item.subtotal) ? item.subtotal : roundCurrency(item.unitPrice * item.quantity),
    };
  });
  const totalPaid = Number.isFinite(data.totalPaid) ? data.totalPaid : Number(data.amountPaid) || 0;
  const status = orderStatuses.includes(data.status) ? data.status : "Pending";
  const orderType = data.orderType === "Advance" ? "Advance" : "Regular";
  const paymentStatus = ["Unpaid", "Partially Paid", "Fully Paid"].includes(data.paymentStatus)
    ? data.paymentStatus
    : totalPaid <= 0
      ? "Unpaid"
      : totalPaid >= total
        ? "Fully Paid"
        : "Partially Paid";
  return {
    id: documentSnapshot.id,
    orderNumber: typeof data.orderNumber === "string" ? data.orderNumber : `#${documentSnapshot.id.slice(-6).toUpperCase()}`,
    customerName: typeof data.customerName === "string"
      ? data.customerName
      : typeof data.customer === "string" ? data.customer : "Walk-in Customer",
    items,
    legacyItems: typeof data.items === "string" ? data.items : "",
    subtotal: Number.isFinite(data.subtotal) ? data.subtotal : total,
    tax: Number.isFinite(data.tax) ? data.tax : 0,
    total,
    totalPaid,
    remainingBalance: Number.isFinite(data.remainingBalance)
      ? data.remainingBalance
      : Number.isFinite(data.balance) ? data.balance : Math.max(0, total - totalPaid),
    cashChange: Number.isFinite(data.cashChange) ? data.cashChange : 0,
    paymentStatus,
    orderType,
    expectedCompletionDate: typeof data.expectedCompletionDate === "string" ? data.expectedCompletionDate : "",
    notes: typeof data.notes === "string" ? data.notes : "",
    status,
    createdAt: data.createdAt || data.createdOn || null,
    updatedAt: data.updatedAt || null,
    statusUpdatedAt: data.statusUpdatedAt || data.updatedAt || data.createdAt || null,
  };
}

function refreshProductViews() {
  for (const [key, line] of cart) {
    if (line.quote) continue;
    const product = products.find((item) => item.id === line.productId);
    if (!product) {
      cart.delete(key);
      continue;
    }
    cart.set(key, {
      ...line,
      name: product.name,
      category: product.category,
      description: productDetails(product),
      unit: product.unit,
      unitPrice: product.price,
    });
  }
  renderCart();
  renderProductRows();
}

function startProductListener() {
  productSubscription = onSnapshot(query(collection(db, "products"), orderBy("name")), (snapshot) => {
    try {
      products.splice(0, products.length, ...snapshot.docs.map(productFromSnapshot));
      refreshProductViews();
    } catch (error) {
      reportFirebaseError("Could not read the product catalog", error);
    }
  }, (error) => reportFirebaseError("Product updates are unavailable", error));
}

function stopProductListener() {
  if (productSubscription) {
    productSubscription();
    productSubscription = null;
  }
}

function startOrderListener() {
  orderSubscription = onSnapshot(collection(db, "orders"), (snapshot) => {
    try {
      const currentOrders = snapshot.docs.map(orderFromSnapshot);
      currentOrders.sort((a, b) => {
        const dateA = dateValue(a.createdAt);
        const dateB = dateValue(b.createdAt);
        return (dateB ? dateB.getTime() : 0) - (dateA ? dateA.getTime() : 0);
      });
      orders.splice(0, orders.length, ...currentOrders);
      renderOrderRows();
    } catch (error) {
      reportFirebaseError("Could not read the order history", error);
    }
  }, (error) => reportFirebaseError("Order updates are unavailable", error));
}

function stopOrderListener() {
  if (orderSubscription) {
    orderSubscription();
    orderSubscription = null;
  }
}

function setAuthMessage(message, error) {
  if (error) console.error("Firebase authentication failed", error);
  document.querySelector("#auth-message").textContent = message;
}

let authStateGeneration = 0;
onAuthStateChanged(auth, async (user) => {
  const generation = ++authStateGeneration;
  stopProductListener();
  stopOrderListener();
  document.querySelector("#app-shell").hidden = true;
  document.querySelector("#auth-screen").hidden = false;
  document.querySelector("#blocked-sign-out").hidden = true;

  if (!user) {
    setAuthMessage("");
    return;
  }

  setAuthMessage("Checking staff access…");
  try {
    const staffDocument = await getDoc(doc(db, "staff", user.uid));
    if (generation !== authStateGeneration) return;
    if (!staffDocument.exists || staffDocument.data().active !== true) {
      setAuthMessage("This account is not authorized for this store. Ask an administrator to enable staff access.");
      document.querySelector("#blocked-sign-out").hidden = false;
      return;
    }

    document.querySelector("#staff-email").textContent = user.email || user.displayName || "Staff account";
    document.querySelector(".avatar").textContent = (user.displayName || user.email || "PS")
      .split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
    document.querySelector("#auth-screen").hidden = true;
    document.querySelector("#app-shell").hidden = false;
    startProductListener();
    startOrderListener();
  } catch (error) {
    if (generation !== authStateGeneration) return;
    setAuthMessage(`Could not verify staff access: ${error.message}`, error);
    document.querySelector("#blocked-sign-out").hidden = false;
  }
}, (error) => setAuthMessage(`Authentication error: ${error.message}`, error));

document.querySelector("#sign-in-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = document.querySelector("#sign-in-email").value.trim();
  const password = document.querySelector("#sign-in-password").value;
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    setAuthMessage(error.message, error);
  }
});

document.querySelector("#google-sign-in").addEventListener("click", async () => {
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (error) {
    setAuthMessage(error.message, error);
  }
});

async function signOut() {
  try {
    await firebaseSignOut(auth);
  } catch (error) {
    setAuthMessage(error.message, error);
  }
}

document.querySelector("#sign-out").addEventListener("click", signOut);
document.querySelector("#blocked-sign-out").addEventListener("click", signOut);

const serviceDialog = document.querySelector("#service-dialog");
const serviceForm = document.querySelector("#service-form");
serviceForm.addEventListener("input", () => updateServicePricePreview(serviceForm));
serviceForm.addEventListener("change", (event) => {
  if (serviceForm.dataset.serviceId === "bookbinding" &&
    event.target.matches('[name="bindingType"], [name="hasNotes"]')) {
    updateBookbindingConditionalFields(serviceForm);
  }
  updateServicePricePreview(serviceForm);
});
serviceForm.addEventListener("submit", (event) => {
  event.preventDefault();
  submitServiceForm(serviceForm);
});
serviceDialog.addEventListener("click", (event) => {
  if (event.target instanceof Element && event.target.closest('[data-action="cancel-service"]')) {
    serviceDialog.close();
  }
});

const orderDetailsDialog = document.querySelector("#order-details-dialog");
orderDetailsDialog.addEventListener("click", (event) => {
  if (event.target instanceof Element && event.target.closest('[data-action="close-order-details"]')) {
    orderDetailsDialog.close();
  }
});
orderDetailsDialog.addEventListener("close", () => {
  orderDetailsRequest += 1;
});

transactionDialog.addEventListener("click", (event) => {
  const target = event.target;
  if (target === transactionDialog) {
    transactionDialog.close();
    return;
  }
  if (!(target instanceof Element)) {
    return;
  }
  const actionButton = target.closest("[data-action]");
  if (!actionButton) return;
  const { action, id } = actionButton.dataset;
  if (action === "close-transaction") {
    transactionDialog.close();
  } else if (action === "select-payment-method") {
    if (["Cash", "GCash"].includes(actionButton.dataset.method)) {
      activePaymentMethod = actionButton.dataset.method;
      renderPaymentMethodButtons();
    }
  } else if (action === "add-payment") {
    paymentEntries.push({
      id: `payment-${Date.now()}-${++paymentEntryNumber}`,
      method: activePaymentMethod,
      amount: "",
      referenceNumber: "",
    });
    renderPaymentEntries();
    const inputs = document.querySelectorAll(".payment-amount");
    if (inputs.length) inputs[inputs.length - 1].focus();
  } else if (action === "remove-payment") {
    paymentEntries = paymentEntries.filter((payment) => payment.id !== id);
    renderPaymentEntries();
  } else if (action === "complete-transaction") {
    completeSale();
  }
});

transactionDialog.addEventListener("input", (event) => {
  if (event.target.matches("#customer-name")) {
    checkoutMetadata.customerName = event.target.value;
  }
  if (event.target.matches("#order-notes")) {
    checkoutMetadata.orderNotes = event.target.value;
  }
  if (event.target.matches(".payment-amount, .payment-reference")) {
    syncPaymentEntriesFromDOM();
  }
});

transactionDialog.addEventListener("change", (event) => {
  if (event.target.matches("#order-type")) {
    checkoutMetadata.orderType = event.target.value;
    updateExpectedCompletionField();
  }
  if (event.target.matches("#expected-completion-date")) {
    checkoutMetadata.expectedCompletionDate = event.target.value;
  }
});

appContent.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;

  const serviceTile = target.closest(".service-tile");
  if (serviceTile) {
    openServiceDialog(serviceTile.dataset.serviceId);
    return;
  }

  const actionButton = target.closest("[data-action]");
  if (actionButton) {
    const { action, id } = actionButton.dataset;
    if (action === "view-order") {
      openOrderDetails(id);
    } else if (action === "close-order-details") {
      orderDetailsDialog.close();
    } else if (action === "increase" || action === "decrease") {
      const line = cart.get(id);
      if (!line) return;
      const next = line.quantity + (action === "increase" ? 1 : -1);
      if (next <= 0) cart.delete(id);
      else {
        const updatedLine = { ...line, quantity: next };
        if (line.configuration) updatedLine.configuration = { ...line.configuration, quantity: next };
        cart.set(id, updatedLine);
      }
      renderCart();
    } else if (action === "edit-cart-item") {
      const line = cart.get(id);
      if (line) openServiceDialog(line.serviceId, line.key);
    } else if (action === "remove-cart-item") {
      cart.delete(id);
      renderCart();
    } else if (action === "clear-cart") {
      cart.clear();
      resetCheckoutDetails();
      renderCart();
    } else if (action === "checkout") {
      openTransactionDialog();
    } else if (action === "new-order") {
      document.querySelector('[data-view="Checkout"]').click();
    } else if (action === "new-product") {
      openProductForm();
    } else if (action === "edit-product") {
      const product = products.find((item) => item.id === id);
      if (product) openProductForm(product);
      else showToast("This product is no longer available.");
    } else if (action === "delete-product") {
      deleteProduct(id);
    } else if (action === "cancel-product-form") {
      const form = document.querySelector("#product-form");
      form.reset();
      delete form.dataset.productId;
      form.hidden = true;
      document.querySelector("#product-form-title").textContent = "Add product";
      updateProductOptionGroups();
    } else if (action === "toggle-customer-form") {
      const form = document.querySelector("#customer-form");
      form.hidden = !form.hidden;
      if (!form.hidden) form.querySelector('[name="name"]').focus();
    }
    return;
  }

  const settingsTab = target.closest("[data-settings-section]");
  if (settingsTab) {
    renderSettings(settingsTab.dataset.settingsSection);
  }
});

appContent.addEventListener("input", (event) => {
  if (event.target.matches("#orders-search")) renderOrderRows();
  if (event.target.matches("#products-search")) renderProductRows();
  if (event.target.matches("#customers-search")) renderCustomerRows();
});

appContent.addEventListener("change", (event) => {
  if (event.target.matches("#orders-status")) renderOrderRows();
  if (event.target.matches(".order-status-select")) {
    updateOrderStatus(event.target.dataset.id, event.target.value);
  }
  if (event.target.matches("#products-category")) renderProductRows();
  if (event.target.matches("#product-category")) updateProductOptionGroups(true);
});

appContent.addEventListener("submit", (event) => {
  if (event.target.matches("#product-form")) {
    event.preventDefault();
    saveProduct(event.target);
  } else if (event.target.matches("#customer-form")) {
    event.preventDefault();
    addCustomer(event.target);
  } else if (event.target.matches(".settings-form")) {
    event.preventDefault();
    showToast("Settings saved");
  }
});

document.querySelectorAll(".nav-item[data-view]").forEach((item) => {
  item.addEventListener("click", () => {
    document.querySelectorAll(".nav-item[data-view]").forEach((navItem) => {
      navItem.classList.toggle("active", navItem === item);
      if (navItem === item) navItem.setAttribute("aria-current", "page");
      else navItem.removeAttribute("aria-current");
    });
    const view = item.dataset.view;
    document.querySelector("#page-title").textContent = view;
    if (view === "Checkout") renderCheckout();
    else if (view === "Orders") renderOrders();
    else if (view === "Products") renderProductsPage();
    else if (view === "Customers") renderCustomers();
    else if (view === "Reports") renderReports();
    else if (view === "Settings") renderSettings();
  });
});

document.querySelector("#expected-completion-date").min = localDateInputValue();
updateExpectedCompletionField();
renderPaymentMethodButtons();
renderPaymentEntries();
renderServices();
renderCart();

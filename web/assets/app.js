"use strict";

const API_ROOT = "./";
const customerPicker = document.querySelector("#customer-picker");
const recipientPicker = document.querySelector("#recipient-picker");
const amountInput = document.querySelector("#amount-input");
const transferForm = document.querySelector("#transfer-form");
const transferList = document.querySelector("#transfer-list");
const searchInput = document.querySelector("#transfer-search");
const formError = document.querySelector("#form-error");
const toastRegion = document.querySelector("#toast-region");
const statusNames = {
  PENDING: "Pending",
  PAID: "Paid",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
};

let customers = [];
let recipients = [];
let transfers = [];
let activeStatus = "";
let toastTimer;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function money(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(Number(value));
}

function initials(value) {
  return String(value || "W")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toUpperCase();
}

function feeFor(amountCents) {
  return Math.max(200, Math.floor((amountCents * 3 + 50) / 100));
}

function formattedDate(value, includeTime = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    ...(includeTime ? { hour: "numeric", minute: "2-digit" } : {}),
  }).format(date);
}

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(new URL(path, new URL(API_ROOT, window.location.href)), {
      ...options,
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new Error("We couldn't reach Wiremit. Check your connection and try again.");
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body?.detail;
    const message = Array.isArray(detail)
      ? detail.map((item) => item.message).join(" ")
      : detail;
    throw new Error(message || `Request failed (${response.status}). Please try again.`);
  }
  return body;
}

function setFormError(message = "") {
  formError.textContent = message;
  formError.classList.toggle("is-visible", Boolean(message));
  amountInput.setAttribute("aria-invalid", message ? "true" : "false");
}

function showToast(message, isError = false) {
  window.clearTimeout(toastTimer);
  toastRegion.innerHTML = "";
  const toast = document.createElement("div");
  toast.className = `toast${isError ? " is-error" : ""}`;
  toast.innerHTML = `<span class="toast-mark" aria-hidden="true">${isError ? "!" : "✓"}</span><span>${escapeHtml(message)}</span>`;
  toastRegion.append(toast);
  toastTimer = window.setTimeout(() => toast.remove(), 4800);
}

function amountCents() {
  const value = Number(amountInput.value);
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100);
}

function updateQuote() {
  const cents = amountCents();
  const valid = cents >= 1000 && cents <= 100000;
  const feeCents = valid ? feeFor(cents) : 200;
  document.querySelector("#fee-quote").textContent = valid ? money(feeCents / 100) : "$—";
  document.querySelector("#total-quote").textContent = valid
    ? money((cents + feeCents) / 100)
    : "$—";
  document.querySelector("#send-button").disabled = !valid || !recipientPicker.value;
  if (formError.classList.contains("is-visible")) setFormError("");
}

function selectedCustomer() {
  return customers.find((customer) => customer.id === customerPicker.value);
}

function updateProfile(customer) {
  const customerInitials = initials(customer?.name);
  document.querySelector("#welcome-heading").textContent = customer
    ? `Welcome back, ${customer.name.split(/\s+/)[0]}`
    : "Welcome back";
  document.querySelector("#sidebar-avatar").textContent = customerInitials;
  document.querySelector("#topbar-avatar").textContent = customerInitials;
}

async function loadCustomers() {
  try {
    customers = await api("customers");
    customerPicker.innerHTML = customers.map((customer) =>
      `<option value="${escapeHtml(customer.id)}">${escapeHtml(customer.name)}</option>`
    ).join("");
    if (customers.length === 0) {
      customerPicker.innerHTML = '<option value="">No demo profiles</option>';
      showToast("No demo customer profiles are available yet.", true);
      return;
    }
    const recipientResults = await Promise.allSettled(customers.map((customer) =>
      api(`customers/${encodeURIComponent(customer.id)}/recipients`)
    ));
    const firstUsableProfile = recipientResults.findIndex(
      (result) => result.status === "fulfilled" && result.value.length > 0
    );
    if (firstUsableProfile >= 0) {
      customerPicker.value = customers[firstUsableProfile].id;
    }
    await loadCustomerWorkspace();
  } catch (error) {
    customerPicker.innerHTML = '<option value="">Profiles unavailable</option>';
    transferList.innerHTML = `<div class="error-state">${escapeHtml(error.message)}</div>`;
    showToast(error.message, true);
  }
}

async function loadCustomerWorkspace() {
  const customer = selectedCustomer();
  if (!customer) return;
  updateProfile(customer);
  recipientPicker.disabled = true;
  recipientPicker.innerHTML = '<option value="">Loading recipients…</option>';
  document.querySelector("#saved-recipient-list").innerHTML =
    '<div class="loading-state"><span class="spinner"></span> Loading…</div>';
  transferList.innerHTML =
    '<div class="loading-state"><span class="spinner"></span> Loading your transfers…</div>';
  setFormError("");

  const results = await Promise.allSettled([
    api(`customers/${encodeURIComponent(customer.id)}/recipients`),
    api(`customers/${encodeURIComponent(customer.id)}/transfers`),
  ]);
  if (results[0].status === "fulfilled") {
    recipients = results[0].value;
    renderRecipients();
  } else {
    recipients = [];
    recipientPicker.innerHTML = '<option value="">Recipients unavailable</option>';
    document.querySelector("#saved-recipient-list").innerHTML =
      `<div class="error-state">${escapeHtml(results[0].reason.message)}</div>`;
  }
  if (results[1].status === "fulfilled") {
    transfers = results[1].value;
    renderTransfers();
    renderMetrics();
  } else {
    transfers = [];
    transferList.innerHTML =
      `<div class="error-state">${escapeHtml(results[1].reason.message)}</div>`;
    document.querySelector("#list-footer").textContent = "";
  }
  recipientPicker.disabled = recipients.length === 0;
  updateQuote();
}

function renderRecipients() {
  recipientPicker.innerHTML = recipients.length
    ? '<option value="">Choose a recipient</option>' + recipients.map((recipient) =>
      `<option value="${escapeHtml(recipient.id)}">${escapeHtml(recipient.name)}</option>`
    ).join("")
    : '<option value="">No saved recipients</option>';
  document.querySelector("#recipient-hint").textContent = recipients.length
    ? "Choose one of your saved recipients."
    : "This demo profile has no saved recipients.";
  document.querySelector("#recipient-count").textContent = String(recipients.length);
  document.querySelector("#saved-recipient-list").innerHTML = recipients.length
    ? recipients.map((recipient, index) => `
      <div class="saved-recipient">
        <span class="recipient-avatar color-${index % 4}">${escapeHtml(initials(recipient.name))}</span>
        <span class="saved-recipient-copy">
          <strong>${escapeHtml(recipient.name)}</strong>
          <span>${escapeHtml(recipient.email || "Saved recipient")}</span>
        </span>
        <span class="recipient-ready" title="Ready to receive transfers"></span>
      </div>`).join("")
    : '<div class="empty-state"><strong>No recipients saved</strong><p>Choose another demo profile to explore the transfer flow.</p></div>';
  document.querySelector("#recipient-initials").textContent = "↗";
}

function renderMetrics() {
  const now = new Date();
  const monthTransfers = transfers.filter((transfer) => {
    const date = new Date(transfer.createdAt);
    return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
  });
  const volume = monthTransfers.reduce((sum, transfer) => sum + Number(transfer.amount), 0);
  const fees = monthTransfers.reduce((sum, transfer) => sum + Number(transfer.fee), 0);
  const paid = monthTransfers.filter((transfer) => transfer.status === "PAID").length;
  const pending = transfers.filter((transfer) => transfer.status === "PENDING").length;
  document.querySelector("#volume-total").textContent = money(volume);
  document.querySelector("#volume-count").textContent =
    `${monthTransfers.length} transfer${monthTransfers.length === 1 ? "" : "s"}`;
  document.querySelector("#successful-count").textContent = String(paid);
  document.querySelector("#fees-total").textContent = money(fees);
  document.querySelector("#pending-count").textContent = String(pending);
}

function renderTransfers() {
  const query = searchInput.value.trim().toLowerCase();
  const visible = transfers.filter((transfer) => {
    const matchesStatus = !activeStatus || transfer.status === activeStatus;
    const recipient = recipients.find((item) => item.id === transfer.recipientId);
    const searchable = `${recipient?.name || ""} ${transfer.id} ${transfer.status}`.toLowerCase();
    return matchesStatus && (!query || searchable.includes(query));
  });
  if (!visible.length) {
    const hasFilters = activeStatus || query;
    transferList.innerHTML = `
      <div class="empty-state">
        <span class="empty-illustration" aria-hidden="true">↗</span>
        <strong>${hasFilters ? "No matching transfers" : "Your next transfer starts here"}</strong>
        <p>${hasFilters ? "Try another status or search term." : "Create a demo transfer to see it appear in your activity."}</p>
      </div>`;
    document.querySelector("#list-footer").textContent = "";
    return;
  }

  transferList.innerHTML = visible.map((transfer, index) => {
    const recipient = recipients.find((item) => item.id === transfer.recipientId);
    const name = recipient?.name || "Saved recipient";
    const status = String(transfer.status).toLowerCase();
    return `
      <article class="transfer-row">
        <div class="transfer-person">
          <span class="recipient-avatar color-${index % 4}">${escapeHtml(initials(name))}</span>
          <span class="person-copy">
            <strong>${escapeHtml(name)}</strong>
            <span>Transfer · ${escapeHtml(transfer.id.slice(0, 8).toUpperCase())}</span>
          </span>
        </div>
        <div class="transfer-date-cell"><span class="row-label">DATE</span><span class="row-value">${escapeHtml(formattedDate(transfer.createdAt, true))}</span></div>
        <div class="transfer-status-cell"><span class="row-label">STATUS</span><span class="status-badge status-${escapeHtml(status)}">${escapeHtml(statusNames[transfer.status] || transfer.status)}</span></div>
        <div class="transfer-amount-cell"><span class="row-label">YOU SEND</span><span class="row-value row-amount">${escapeHtml(money(transfer.amount))}</span></div>
        <div class="transfer-action-cell">${transfer.status === "PENDING"
          ? `<button class="cancel-button" type="button" data-cancel-id="${escapeHtml(transfer.id)}" aria-label="Cancel transfer to ${escapeHtml(name)}">Cancel</button>`
          : `<span class="row-label">FEE ${escapeHtml(money(transfer.fee))}</span>`}</div>
      </article>`;
  }).join("");
  document.querySelector("#list-footer").textContent =
    `Showing ${visible.length} of ${transfers.length} transfer${transfers.length === 1 ? "" : "s"}`;
}

async function refreshTransfers() {
  const customer = selectedCustomer();
  if (!customer) return;
  transfers = await api(`customers/${encodeURIComponent(customer.id)}/transfers`);
  renderTransfers();
  renderMetrics();
}

async function cancelTransfer(transferId) {
  try {
    await api(`transfers/${encodeURIComponent(transferId)}/cancel`, { method: "PATCH" });
    await refreshTransfers();
    showToast("Transfer cancelled. No funds were moved.");
  } catch (error) {
    showToast(error.message, true);
  }
}

transferForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setFormError("");
  const cents = amountCents();
  if (cents < 1000 || cents > 100000) {
    setFormError("Enter an amount between $10.00 and $1,000.00.");
    amountInput.focus();
    return;
  }
  if (cents / 100 !== Number(amountInput.value)) {
    setFormError("Enter an amount with no more than two decimal places.");
    amountInput.focus();
    return;
  }
  if (!recipientPicker.value) {
    setFormError("Choose one of your saved recipients.");
    recipientPicker.focus();
    return;
  }

  const button = document.querySelector("#send-button");
  button.disabled = true;
  button.querySelector("span:first-child").textContent = "Creating transfer…";
  try {
    const transfer = await api("transfers", {
      method: "POST",
      body: JSON.stringify({
        customerId: customerPicker.value,
        recipientId: recipientPicker.value,
        amount: (cents / 100).toFixed(2),
      }),
    });
    amountInput.value = "";
    await refreshTransfers();
    activeStatus = "";
    document.querySelectorAll(".filter-chip").forEach((chip) => {
      chip.classList.toggle("is-selected", chip.dataset.status === "");
    });
    renderTransfers();
    showToast(`Transfer created for ${money(transfer.total)} total. It is now pending.`);
  } catch (error) {
    setFormError(error.message);
  } finally {
    button.querySelector("span:first-child").textContent = "Create transfer";
    updateQuote();
  }
});

customerPicker.addEventListener("change", () => {
  loadCustomerWorkspace().catch((error) => showToast(error.message, true));
});
recipientPicker.addEventListener("change", () => {
  document.querySelector("#recipient-initials").textContent =
    initials(recipients.find((recipient) => recipient.id === recipientPicker.value)?.name) || "↗";
  updateQuote();
});
amountInput.addEventListener("input", updateQuote);
searchInput.addEventListener("input", renderTransfers);
document.querySelectorAll(".filter-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    activeStatus = chip.dataset.status;
    document.querySelectorAll(".filter-chip").forEach((item) => {
      item.classList.toggle("is-selected", item === chip);
    });
    renderTransfers();
  });
});
document.querySelectorAll("[data-amount]").forEach((button) => {
  button.addEventListener("click", () => {
    amountInput.value = button.dataset.amount;
    updateQuote();
    amountInput.focus();
  });
});
transferList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-cancel-id]");
  if (button) cancelTransfer(button.dataset.cancelId);
});
document.querySelector("#new-transfer-button").addEventListener("click", () => {
  document.querySelector("#send").scrollIntoView({ behavior: "smooth", block: "center" });
  amountInput.focus({ preventScroll: true });
});
document.querySelector("#mobile-menu").addEventListener("click", (event) => {
  const sidebar = document.querySelector("#sidebar");
  const opened = sidebar.classList.toggle("is-open");
  event.currentTarget.setAttribute("aria-expanded", String(opened));
  event.currentTarget.setAttribute("aria-label", opened ? "Close navigation" : "Open navigation");
});
document.querySelectorAll(".nav-link").forEach((link) => {
  link.addEventListener("click", () => {
    document.querySelectorAll(".nav-link").forEach((item) => item.classList.toggle("is-active", item === link));
    document.querySelector("#sidebar").classList.remove("is-open");
    document.querySelector("#mobile-menu").setAttribute("aria-expanded", "false");
  });
});

const today = new Intl.DateTimeFormat("en", {
  weekday: "long",
  month: "long",
  day: "numeric",
}).format(new Date());
document.querySelector("#today-label").textContent = today.toUpperCase();
loadCustomers();

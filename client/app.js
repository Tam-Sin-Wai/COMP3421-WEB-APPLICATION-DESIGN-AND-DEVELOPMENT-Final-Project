const state = {
  token: localStorage.getItem("roomToken") || "",
  user: JSON.parse(localStorage.getItem("roomUser") || "null"),
  rooms: [],
  reservations: [],
  pendingBookingRoomId: null,
  statusFilter: "confirmed",
  roomSearchRequestId: 0,
  adminReservationSearchRequestId: 0,
  authMode: "login"
};

async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({ error: "The server returned an invalid response." }));
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);
}

function toast(message, type = "success") {
  const item = document.createElement("div");
  item.className = `toast ${type === "error" ? "error" : ""}`;
  item.textContent = message;
  document.getElementById("toast-region").append(item);
  setTimeout(() => item.remove(), 4000);
}

function formatDate(dateString) {
  return new Intl.DateTimeFormat("en-HK", { dateStyle: "medium" }).format(new Date(`${dateString}T12:00:00`));
}

function hongKongDateString(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function getMinimumBookableDate(rooms) {
  const today = hongKongDateString();
  const hasAvailabilityToday = rooms.some(room =>
    room.next_bookable && room.next_bookable.date === today
  );
  if (hasAvailabilityToday) return today;
  const tomorrow = new Date(`${today}T00:00:00.000Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return tomorrow.toISOString().slice(0, 10);
}

function updateDatePickerMinimum(rooms) {
  const minimumDate = getMinimumBookableDate(rooms);
  document.getElementById("availability-date").min = minimumDate;
  document.getElementById("booking-date").min = minimumDate;
  return minimumDate;
}

function isTodayFullyBooked(nextBookable) {
  if (!nextBookable || nextBookable.date <= hongKongDateString()) return false;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Hong_Kong",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date()).map(part => [part.type, part.value]));
  return `${parts.hour}:${parts.minute}:${parts.second}` <= "21:30:00";
}

function hongKongTimeString(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Hong_Kong",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.hour}:${parts.minute}`;
}

function formatNextBookable(slot) {
  if (!slot) return "No upcoming slot";
  const today = hongKongDateString();
  const tomorrowDate = new Date(`${today}T00:00:00.000Z`);
  tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1);
  const tomorrow = tomorrowDate.toISOString().slice(0, 10);
  const dateLabel = slot.date === today
    ? "Today"
    : slot.date === tomorrow
      ? "Tomorrow"
      : formatDate(slot.date);
  return `${dateLabel} · ${slot.start_time}–${slot.end_time}`;
}

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function setRoute() {
  const route = (location.hash.slice(1) || "home").split("/")[0];
  if (["bookings", "profile"].includes(route) && !state.user) {
    location.hash = "home";
    openAuth("login");
    return;
  }
  if (route === "admin" && (!state.user || state.user.role !== "admin")) {
    location.hash = "home";
    toast("Administrator access is required.", "error");
    return;
  }

  document.querySelectorAll(".view").forEach(view => view.classList.remove("active"));
  const view = document.getElementById(`view-${route}`);
  if (!view) {
    document.getElementById("view-home").classList.add("active");
  } else {
    view.classList.add("active");
  }
  document.querySelectorAll(".nav-links a").forEach(link => {
    link.classList.toggle("active", link.dataset.route === route);
  });
  document.querySelector(".nav-links").classList.remove("open");
  document.querySelector(".nav-toggle").setAttribute("aria-expanded", "false");
  if (route === "search") loadRooms();
  if (route === "bookings") loadBookings();
  if (route === "profile") renderProfile();
  if (route === "admin") loadAdmin();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function updateAuthUI() {
  const button = document.getElementById("auth-button");
  const adminLink = document.querySelector(".admin-link");
  const welcomeMessage = document.getElementById("welcome-message");
  if (state.user) {
    button.textContent = "Sign out";
    adminLink.hidden = state.user.role !== "admin";
    welcomeMessage.textContent = `Welcome back "${state.user.name}"!`;
    welcomeMessage.hidden = false;
  } else {
    button.textContent = "Sign in";
    adminLink.hidden = true;
    welcomeMessage.textContent = "";
    welcomeMessage.hidden = true;
  }
}

async function loadRooms(query = {}) {
  const requestId = ++state.roomSearchRequestId;
  try {
    const params = new URLSearchParams(query);
    const data = await api(`/api/rooms${params.size ? `?${params}` : ""}`);
    if (requestId !== state.roomSearchRequestId) return;
    state.rooms = data.rooms;
    renderRooms(data.rooms, "search-results");
    if (!document.querySelector(".view.active").id.includes("search")) return;
  } catch (error) {
    if (requestId === state.roomSearchRequestId) toast(error.message, "error");
  }
}

function getRoomSearchQuery() {
  const query = {};
  const search = document.getElementById("room-search").value.trim();
  const capacity = document.getElementById("capacity-filter").value;
  const date = document.getElementById("availability-date").value;
  const startTime = document.getElementById("availability-start").value;
  const endTime = document.getElementById("availability-end").value;
  if (search) query.search = search;
  if (capacity) query.capacity = capacity;
  if (startTime || endTime) {
    if (!startTime || !endTime || !date) {
      throw new Error("Choose a date, start time, and end time to search availability.");
    }
    query.date = date;
    query.startTime = startTime;
    query.endTime = endTime;
  }
  return query;
}

function searchRooms() {
  try {
    loadRooms(getRoomSearchQuery());
  } catch (error) {
    toast(error.message, "error");
  }
}

function populateSearchTimeOptions() {
  const start = 8 * 60 + 30;
  const closing = 22 * 60 + 30;
  const interval = 60;
  const startSelect = document.getElementById("availability-start");
  const endSelect = document.getElementById("availability-end");

  for (let minute = start; minute <= closing - 60; minute += interval) {
    const option = document.createElement("option");
    option.value = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
    option.textContent = option.value;
    startSelect.append(option);
  }
  for (let minute = start + interval; minute <= closing; minute += interval) {
    const option = document.createElement("option");
    option.value = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
    option.textContent = option.value;
    endSelect.append(option);
  }
}

async function loadFeatured() {
  try {
    const data = await api("/api/rooms");
    state.rooms = data.rooms;
    updateDatePickerMinimum(data.rooms);
    renderRooms(data.rooms.slice(0, 3), "featured-rooms");
    document.getElementById("stat-rooms").textContent = data.rooms.length;
  } catch (error) {
    toast(error.message, "error");
  }
}

function renderRooms(rooms, containerId) {
  const container = document.getElementById(containerId);
  if (!rooms.length) {
    container.innerHTML = '<div class="empty-state"><strong>No rooms match your search.</strong><p>Try another room name, equipment or capacity.</p></div>';
    return;
  }
  container.innerHTML = rooms.map(room => {
    const fullyBookedToday = isTodayFullyBooked(room.next_bookable);
    const nextBookable = escapeHtml(formatNextBookable(room.next_bookable));
    return `
      <article class="room-card">
        <div class="room-image" aria-hidden="true">${escapeHtml(room.name.slice(0, 2))}</div>
        <div class="room-content">
          <h3>${escapeHtml(room.name)}</h3>
          <div class="room-meta${fullyBookedToday ? " room-meta-full" : ""}">
            <span>${fullyBookedToday ? '<span class="availability-alert" aria-hidden="true">!</span> Today is fully booked' : "Next bookable"}</span>
            <strong>${fullyBookedToday ? "Next: " : ""}${nextBookable}</strong>
          </div>
          <p class="room-equipment">${escapeHtml(room.equipment || "Standard room equipment")}</p>
          <div class="room-footer">
            <span class="capacity">● Up to ${room.capacity} people</span>
            <button class="button button-outline button-small" type="button" data-book-room="${room.id}">View & book</button>
          </div>
        </div>
      </article>
    `;
  }).join("");
}

function openAuth(mode = "login") {
  state.authMode = mode;
  document.getElementById("auth-dialog").showModal();
  const register = mode === "register";
  document.getElementById("auth-title").textContent = register ? "Create account" : "Sign in";
  document.getElementById("auth-submit").textContent = register ? "Create account" : "Sign in";
  document.getElementById("auth-switch-text").textContent = register ? "Already have an account?" : "New to Room Booking?";
  document.getElementById("auth-switch").textContent = register ? "Sign in" : "Create account";
  document.getElementById("register-name-field").hidden = !register;
  document.getElementById("register-name").required = register;
  document.getElementById("auth-password").autocomplete = register ? "new-password" : "current-password";
  document.querySelector(".auth-hint").textContent = register
    ? "Use an email address where you can receive booking confirmations."
    : "Sign in with your email address.";
  document.getElementById("auth-error").textContent = "";
}

async function openBooking(roomId, bookingDate = localDateString()) {
  if (!state.user) {
    state.pendingBookingRoomId = Number(roomId);
    openAuth("login");
    toast("Sign in before making a reservation.");
    return;
  }
  let rooms;
  try {
    rooms = (await api("/api/rooms")).rooms;
  } catch (error) {
    toast(error.message, "error");
    return;
  }
  const room = rooms.find(item => item.id === Number(roomId));
  if (!room) {
    toast("Room not found.", "error");
    return;
  }
  document.getElementById("booking-room-id").value = room.id;
  document.getElementById("booking-room-title").textContent = room.name;
  const dateInput = document.getElementById("booking-date");
  const minimumDate = updateDatePickerMinimum(rooms);
  dateInput.min = minimumDate;
  dateInput.value = bookingDate < minimumDate ? minimumDate : bookingDate;
  document.getElementById("booking-attendees").max = room.capacity;
  document.getElementById("booking-attendees").value = 1;
  document.getElementById("booking-purpose").value = "";
  document.getElementById("booking-error").textContent = "";
  await loadAvailability(room.id, dateInput.value);
  document.getElementById("booking-dialog").showModal();
}

async function openNextAvailableBooking() {
  const date = localDateString();
  if (!state.rooms.length) {
    state.rooms = (await api("/api/rooms")).rooms;
  }
  const libraryRooms = state.rooms.filter(room => room.name.startsWith("PQ"));
  let nextAvailable = null;
  for (const room of libraryRooms) {
    const data = await api(`/api/rooms/${room.id}/availability?date=${encodeURIComponent(date)}`);
    const slot = data.slots.find(item => item.available);
    if (slot && (!nextAvailable || slot.start < nextAvailable.start)) {
      nextAvailable = { room, start: slot.start };
    }
  }
  if (!nextAvailable) {
    toast("No Pao Yue-kong Library rooms are available today.", "error");
    return;
  }
  await openBooking(nextAvailable.room.id, date);
}

async function loadAvailability(roomId, date) {
  try {
    const data = await api(`/api/rooms/${roomId}/availability?date=${encodeURIComponent(date)}`);
    const start = document.getElementById("booking-start");
    const end = document.getElementById("booking-end");
    start.innerHTML = data.slots.map(slot =>
      `<option value="${slot.start}" ${slot.available ? "" : "disabled"}>${slot.start}</option>`
    ).join("");
    end.innerHTML = data.slots.map(slot =>
      `<option value="${slot.end}" ${slot.available ? "" : "disabled"}>${slot.end}</option>`
    ).join("");
    document.getElementById("slots-list").innerHTML = data.slots.map(slot => `
      <button type="button" class="slot ${slot.available ? "available" : "unavailable"}"
        data-slot-start="${slot.start}" data-slot-end="${slot.end}" ${slot.available ? "" : "disabled"}>
        ${slot.start}–${slot.end}
      </button>
    `).join("");
  } catch (error) {
    document.getElementById("booking-error").textContent = error.message;
  }
}

async function loadBookings() {
  if (!state.user) return;
  try {
    const data = await api("/api/reservations");
    state.reservations = data.reservations;
    renderBookings();
  } catch (error) {
    toast(error.message, "error");
  }
}

function renderBookings() {
  let reservations = [...state.reservations];
  if (state.statusFilter === "confirmed") {
    const now = new Date();
    const today = hongKongDateString(now);
    const currentTime = hongKongTimeString(now);
    reservations = reservations.filter(item =>
      item.status === "confirmed" &&
      (item.date > today || (item.date === today && item.start_time > currentTime))
    );
  } else if (state.statusFilter !== "all") {
    reservations = reservations.filter(item => item.status === state.statusFilter);
  }
  const container = document.getElementById("booking-list");
  if (!reservations.length) {
    container.innerHTML = state.statusFilter === "confirmed"
      ? '<div class="empty-state"><strong>No upcoming bookings.</strong><p>Browse rooms to make a reservation.</p></div>'
      : '<div class="empty-state"><strong>No bookings found.</strong><p>Choose a room to create your first reservation.</p></div>';
    return;
  }
  container.innerHTML = reservations.map(item => {
    const date = new Date(`${item.date}T12:00:00`);
    const month = date.toLocaleDateString("en-HK", { month: "short" }).toUpperCase();
    return `
      <article class="booking-card">
        <div class="booking-date"><span>${month}</span><strong>${date.getDate()}</strong></div>
        <div>
          <h3>${escapeHtml(item.room_name)}</h3>
          <p>${escapeHtml(formatDate(item.date))} · ${item.start_time}–${item.end_time}</p>
          <p>${escapeHtml(item.purpose)} · ${item.attendees} attendee${item.attendees === 1 ? "" : "s"}</p>
          <span class="status ${item.status === "cancelled" ? "cancelled" : ""}">${item.status}</span>
        </div>
        <div class="booking-actions">
          ${item.status === "confirmed" ? `
            <button class="button button-danger button-small" type="button" data-cancel-booking="${item.id}">Cancel</button>
          ` : ""}
        </div>
      </article>
    `;
  }).join("");
}

function renderProfile() {
  if (!state.user) return;
  document.getElementById("profile-name").textContent = state.user.name;
  document.getElementById("profile-email").textContent = state.user.email;
  document.getElementById("profile-avatar").textContent = state.user.name.charAt(0).toUpperCase();
  document.getElementById("profile-name-input").value = state.user.name;
  document.getElementById("profile-email-input").value = state.user.email;
}

async function loadAdmin() {
  if (!state.user || state.user.role !== "admin") return;
  try {
    const [stats, rooms] = await Promise.all([
      api("/api/admin/stats"),
      api("/api/admin/rooms")
    ]);
    document.getElementById("admin-stats").innerHTML = `
      <article><span>${stats.rooms}</span><small>Active rooms</small></article>
      <article><span>${stats.users}</span><small>Users</small></article>
      <article><span>${stats.confirmed}</span><small>Confirmed bookings</small></article>
    `;
    document.getElementById("admin-room-list").innerHTML = rooms.rooms.map(room => `
      <tr>
        <td><strong>${escapeHtml(room.name)}</strong></td>
        <td>${room.capacity}</td>
        <td><span class="status ${room.active ? "" : "cancelled"}">${room.active ? "Active" : "Inactive"}</span></td>
        <td>
          <button class="button button-outline button-small" type="button" data-edit-room="${room.id}">Edit</button>
          ${room.active ? `<button class="button button-danger button-small" type="button" data-delete-room="${room.id}">Disable</button>` : ""}
        </td>
      </tr>
    `).join("");
    await loadAdminReservations(document.getElementById("admin-booking-search").value.trim());
  } catch (error) {
    toast(error.message, "error");
  }
}

function renderAdminReservations(reservations) {
  const tbody = document.getElementById("admin-booking-list");
  if (!reservations.length) {
    tbody.innerHTML = '<tr><td colspan="8">No bookings match your search.</td></tr>';
    return;
  }
  tbody.innerHTML = reservations.map(reservation => `
    <tr>
      <td>${escapeHtml(formatDate(reservation.date))}</td>
      <td>${escapeHtml(reservation.start_time)}-${escapeHtml(reservation.end_time)}</td>
      <td><strong>${escapeHtml(reservation.room_name)}</strong></td>
      <td>${reservation.attendees}</td>
      <td><span class="admin-booking-user">
        <strong>${escapeHtml(reservation.user_name)}</strong>
        <small>${escapeHtml(reservation.user_email)}</small>
      </span></td>
      <td>${escapeHtml(reservation.purpose)}</td>
      <td><span class="status ${reservation.status === "confirmed" ? "" : "cancelled"}">${escapeHtml(reservation.status)}</span></td>
      <td><button class="button button-danger button-small" type="button" data-delete-reservation="${reservation.id}">Delete</button></td>
    </tr>
  `).join("");
}

async function loadAdminReservations(search = "") {
  const requestId = ++state.adminReservationSearchRequestId;
  try {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    const data = await api(`/api/admin/reservations${params.size ? `?${params}` : ""}`);
    if (requestId !== state.adminReservationSearchRequestId) return;
    renderAdminReservations(data.reservations);
  } catch (error) {
    if (requestId === state.adminReservationSearchRequestId) toast(error.message, "error");
  }
}

document.addEventListener("click", async event => {
  const nextAvailableButton = event.target.closest("#next-available-card");
  if (nextAvailableButton) {
    nextAvailableButton.disabled = true;
    try {
      await openNextAvailableBooking();
    } catch (error) {
      toast(error.message, "error");
    } finally {
      nextAvailableButton.disabled = false;
    }
    return;
  }

  const bookButton = event.target.closest("[data-book-room]");
  if (bookButton) openBooking(bookButton.dataset.bookRoom);

  const cancelButton = event.target.closest("[data-cancel-booking]");
  if (cancelButton) {
    if (!confirm("Cancel this reservation?")) return;
    try {
      await api(`/api/reservations/${cancelButton.dataset.cancelBooking}`, { method: "DELETE" });
      toast("Reservation cancelled.");
      loadBookings();
    } catch (error) {
      toast(error.message, "error");
    }
  }

  const slot = event.target.closest("[data-slot-start]");
  if (slot && !slot.disabled) {
    document.querySelectorAll(".slot").forEach(item => item.classList.remove("selected"));
    slot.classList.add("selected");
    document.getElementById("booking-start").value = slot.dataset.slotStart;
    document.getElementById("booking-end").value = slot.dataset.slotEnd;
  }

  const editRoom = event.target.closest("[data-edit-room]");
  if (editRoom) openRoomDialog(Number(editRoom.dataset.editRoom));
  const deleteRoom = event.target.closest("[data-delete-room]");
  if (deleteRoom) {
    if (!confirm("Disable this room? Existing reservations remain in the system.")) return;
    try {
      await api(`/api/admin/rooms/${deleteRoom.dataset.deleteRoom}`, { method: "DELETE" });
      toast("Room disabled.");
      loadAdmin();
    } catch (error) {
      toast(error.message, "error");
    }
  }

  const deleteReservation = event.target.closest("[data-delete-reservation]");
  if (deleteReservation) {
    if (!confirm("Permanently delete this booking? This action cannot be undone.")) return;
    try {
      await api(`/api/admin/reservations/${deleteReservation.dataset.deleteReservation}`, {
        method: "DELETE"
      });
      toast("Booking permanently deleted.");
      await loadAdmin();
    } catch (error) {
      toast(error.message, "error");
    }
  }
});

document.getElementById("auth-button").addEventListener("click", async () => {
  if (state.user) {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch (_) {}
    state.user = null;
    state.token = "";
    localStorage.removeItem("roomToken");
    localStorage.removeItem("roomUser");
    updateAuthUI();
    location.hash = "home";
    toast("Signed out.");
  } else {
    openAuth("login");
  }
});

document.getElementById("auth-switch").addEventListener("click", () => {
  openAuth(state.authMode === "login" ? "register" : "login");
});

document.querySelectorAll(".dialog-close").forEach(button => {
  button.addEventListener("click", () => button.closest("dialog").close());
});

document.getElementById("auth-form").addEventListener("submit", async event => {
  event.preventDefault();
  const register = state.authMode === "register";
  const payload = {
    email: document.getElementById("auth-email").value.trim(),
    password: document.getElementById("auth-password").value
  };
  if (register) payload.name = document.getElementById("register-name").value.trim();
  try {
    const data = await api(register ? "/api/auth/register" : "/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    state.token = data.token;
    state.user = data.user;
    localStorage.setItem("roomToken", state.token);
    localStorage.setItem("roomUser", JSON.stringify(state.user));
    updateAuthUI();
    document.getElementById("auth-dialog").close();
    toast(register ? "Account created." : "Welcome back.");
    const pendingBookingRoomId = state.pendingBookingRoomId;
    state.pendingBookingRoomId = null;
    if (pendingBookingRoomId !== null) await openBooking(pendingBookingRoomId);
    if (location.hash === "#profile" || location.hash === "#bookings") setRoute();
  } catch (error) {
    document.getElementById("auth-error").textContent = error.message;
  }
});

document.getElementById("booking-date").addEventListener("change", event => {
  loadAvailability(document.getElementById("booking-room-id").value, event.target.value);
});

document.getElementById("booking-form").addEventListener("submit", async event => {
  event.preventDefault();
  const payload = {
    roomId: Number(document.getElementById("booking-room-id").value),
    date: document.getElementById("booking-date").value,
    startTime: document.getElementById("booking-start").value,
    endTime: document.getElementById("booking-end").value,
    attendees: Number(document.getElementById("booking-attendees").value),
    purpose: document.getElementById("booking-purpose").value
  };
  try {
    const result = await api("/api/reservations", { method: "POST", body: JSON.stringify(payload) });
    document.getElementById("booking-dialog").close();
    const message = [result.message, result.email && result.email.message].filter(Boolean).join(" ");
    toast(message, result.email && !result.email.sent ? "error" : "success");
    location.hash = "bookings";
  } catch (error) {
    document.getElementById("booking-error").textContent = error.message;
  }
});

let roomSearchTimer;
document.getElementById("room-search").addEventListener("input", event => {
  clearTimeout(roomSearchTimer);
  roomSearchTimer = setTimeout(searchRooms, 200);
});

document.getElementById("search-button").addEventListener("click", () => {
  clearTimeout(roomSearchTimer);
  searchRooms();
});

document.getElementById("room-search").addEventListener("keydown", event => {
  if (event.key === "Enter") document.getElementById("search-button").click();
});

document.getElementById("availability-date").min = hongKongDateString();
populateSearchTimeOptions();

document.querySelectorAll(".filter-tabs button").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".filter-tabs button").forEach(item => item.classList.remove("active"));
    button.classList.add("active");
    state.statusFilter = button.dataset.status;
    renderBookings();
  });
});

document.querySelector(".nav-toggle").addEventListener("click", event => {
  const nav = document.querySelector(".nav-links");
  nav.classList.toggle("open");
  event.currentTarget.setAttribute("aria-expanded", String(nav.classList.contains("open")));
});

document.getElementById("add-room-button").addEventListener("click", () => openRoomDialog());

let adminReservationSearchTimer;
document.getElementById("admin-booking-search").addEventListener("input", event => {
  clearTimeout(adminReservationSearchTimer);
  const search = event.currentTarget.value.trim();
  adminReservationSearchTimer = setTimeout(() => loadAdminReservations(search), 200);
});

async function openRoomDialog(roomId) {
  document.getElementById("room-edit-id").value = roomId || "";
  document.getElementById("room-dialog-title").textContent = roomId ? "Edit room" : "Add room";
  document.getElementById("room-error").textContent = "";
  if (roomId) {
    try {
      const data = await api("/api/admin/rooms");
      const room = data.rooms.find(item => item.id === roomId);
      if (!room) throw new Error("Room not found.");
      document.getElementById("room-name").value = room.name;
      document.getElementById("room-capacity").value = room.capacity;
      document.getElementById("room-equipment").value = room.equipment;
      document.getElementById("room-description").value = room.description;
    } catch (error) {
      toast(error.message, "error");
      return;
    }
  } else {
    document.getElementById("room-form").reset();
  }
  document.getElementById("room-dialog").showModal();
}

document.getElementById("room-form").addEventListener("submit", async event => {
  event.preventDefault();
  const roomId = document.getElementById("room-edit-id").value;
  const payload = {
    name: document.getElementById("room-name").value,
    capacity: Number(document.getElementById("room-capacity").value),
    equipment: document.getElementById("room-equipment").value,
    description: document.getElementById("room-description").value
  };
  try {
    await api(roomId ? `/api/admin/rooms/${roomId}` : "/api/admin/rooms", {
      method: roomId ? "PATCH" : "POST",
      body: JSON.stringify(payload)
    });
    document.getElementById("room-dialog").close();
    toast(roomId ? "Room updated." : "Room created.");
    loadAdmin();
  } catch (error) {
    document.getElementById("room-error").textContent = error.message;
  }
});

window.addEventListener("hashchange", setRoute);
updateAuthUI();
loadFeatured();
setRoute();

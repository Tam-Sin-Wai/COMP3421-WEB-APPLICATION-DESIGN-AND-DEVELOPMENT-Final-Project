const express = require("express");
const crypto = require("crypto");
const path = require("path");
const { db, initializeDatabase } = require("./database");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const staticDirectory = process.env.VERCEL
  ? path.join(__dirname, "..", "public")
  : path.join(__dirname, "..", "client");
let databaseReady;

app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: false }));
app.use(express.static(staticDirectory));

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt, savedHash] = stored.split(":");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  const saved = Buffer.from(savedHash, "hex");
  const candidate = Buffer.from(hash, "hex");
  return saved.length === candidate.length && crypto.timingSafeEqual(candidate, saved);
}

function getToken(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

async function getUser(req) {
  const token = getToken(req);
  if (!token) return null;
  return db.get(`
    SELECT u.id,u.name,u.email,u.role
    FROM auth_sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at > ?
  `, [hashToken(token), new Date().toISOString()]);
}

async function createSession(user, executor = db) {
  const token = crypto.randomBytes(32).toString("hex");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await executor.run("DELETE FROM auth_sessions WHERE expires_at <= ?", [now.toISOString()]);
  await executor.run(
    "INSERT INTO auth_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)",
    [hashToken(token), user.id, expiresAt]
  );
  return token;
}

function requireAuth(req, res, next) {
  getUser(req).then(user => {
    if (!user) return res.status(401).json({ error: "Please sign in to continue." });
    req.user = user;
    next();
  }).catch(next);
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ error: "Administrator access required." });
  }
  next();
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function ensureDatabaseReady() {
  if (!databaseReady) {
    databaseReady = (async () => {
      if (process.env.NODE_ENV === "production" && !db.isPostgres) {
        throw new Error("DATABASE_URL must be set to persistent PostgreSQL in production.");
      }
      await initializeDatabase();
      const userCount = await db.get("SELECT COUNT(*) AS count FROM users");
      if (Number(userCount.count) === 0) await require("./seed")();
    })().catch(error => {
      databaseReady = null;
      throw error;
    });
  }
  return databaseReady;
}

app.use(asyncRoute(async (req, res, next) => {
  await ensureDatabaseReady();
  next();
}));

function parseTime(value) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value || "")) return null;
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return false;
  const [year, month, day] = value.split("-").map(Number);
  return date.getFullYear() === year && date.getMonth() + 1 === month && date.getDate() === day;
}

async function findConflict(executor, roomId, date, startTime, endTime, excludeId = null) {
  let sql = `
    SELECT id FROM reservations
    WHERE room_id=? AND date=? AND status='confirmed'
      AND start_time < ? AND end_time > ?`;
  const params = [roomId, date, endTime, startTime];
  if (excludeId !== null) {
    sql += " AND id <> ?";
    params.push(excludeId);
  }
  return executor.get(sql, params);
}

function isUniqueViolation(error) {
  return error.code === "23505" || error.code === "SQLITE_CONSTRAINT_UNIQUE";
}

app.post("/api/auth/register", asyncRoute(async (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (name.length < 2) return res.status(400).json({ error: "Name must be at least 2 characters." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Enter a valid email address." });
  if (password.length < 8) return res.status(400).json({ error: "Password must be at least 8 characters." });
  const passwordHash = hashPassword(password);
  try {
    const result = await db.transaction(async tx => {
      const inserted = await tx.get(
        "INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?) RETURNING id",
        [name, email, passwordHash, "student"]
      );
      const user = await tx.get("SELECT id,name,email,role FROM users WHERE id=?", [inserted.id]);
      return { user, token: await createSession(user, tx) };
    });
    return res.status(201).json(result);
  } catch (error) {
    if (isUniqueViolation(error)) return res.status(409).json({ error: "An account already exists for this email." });
    throw error;
  }
}));

app.post("/api/auth/login", asyncRoute(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const user = await db.get("SELECT * FROM users WHERE email=?", [email]);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: "Incorrect email or password." });
  }
  const safeUser = { id: user.id, name: user.name, email: user.email, role: user.role };
  const token = await createSession(safeUser);
  res.json({ token, user: safeUser });
}));

app.post("/api/auth/logout", requireAuth, asyncRoute(async (req, res) => {
  await db.run("DELETE FROM auth_sessions WHERE token_hash=?", [hashToken(getToken(req))]);
  res.json({ ok: true });
}));

app.get("/api/auth/me", requireAuth, (req, res) => res.json({ user: req.user }));

app.get("/api/rooms", asyncRoute(async (req, res) => {
  const search = String(req.query.search || "").trim();
  const capacity = Number.parseInt(req.query.capacity, 10);
  let sql = "SELECT * FROM rooms WHERE active=1";
  const params = [];
  if (search) {
    sql += " AND (LOWER(name) LIKE LOWER(?) OR LOWER(building) LIKE LOWER(?) OR LOWER(equipment) LIKE LOWER(?))";
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (Number.isInteger(capacity) && capacity > 0) {
    sql += " AND capacity >= ?";
    params.push(capacity);
  }
  sql += " ORDER BY building,name";
  res.json({ rooms: await db.all(sql, params) });
}));

app.get("/api/rooms/:id/availability", asyncRoute(async (req, res) => {
  const roomId = Number(req.params.id);
  const date = String(req.query.date || "");
  if (!validDate(date)) return res.status(400).json({ error: "Choose a valid date." });
  const room = await db.get("SELECT * FROM rooms WHERE id=? AND active=1", [roomId]);
  if (!room) return res.status(404).json({ error: "Room not found." });
  const occupied = await db.all(
    "SELECT start_time,end_time FROM reservations WHERE room_id=? AND date=? AND status='confirmed' ORDER BY start_time",
    [roomId, date]
  );
  const slots = [];
  for (let minutes = 9 * 60; minutes <= 21 * 60 - 60; minutes += 60) {
    const start = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const endMinutes = minutes + 60;
    const end = `${String(Math.floor(endMinutes / 60)).padStart(2, "0")}:${String(endMinutes % 60).padStart(2, "0")}`;
    const available = !occupied.some(item => item.start_time < end && item.end_time > start);
    slots.push({ start, end, available });
  }
  res.json({ room, slots, occupied });
}));

app.post("/api/reservations", requireAuth, asyncRoute(async (req, res) => {
  const roomId = Number(req.body.roomId);
  const date = String(req.body.date || "");
  const startTime = String(req.body.startTime || "");
  const endTime = String(req.body.endTime || "");
  const purpose = String(req.body.purpose || "").trim();
  const attendees = Number(req.body.attendees);

  if (!validDate(date)) return res.status(400).json({ error: "Choose a valid date." });
  if (date < new Date().toISOString().slice(0, 10)) {
    return res.status(400).json({ error: "Bookings must start from today." });
  }
  const startMinutes = parseTime(startTime);
  const endMinutes = parseTime(endTime);
  if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
    return res.status(400).json({ error: "Choose a valid start and end time." });
  }
  if (startMinutes < 540 || endMinutes > 1260) {
    return res.status(400).json({ error: "Bookings are available from 09:00 to 21:00." });
  }
  if (purpose.length < 3) return res.status(400).json({ error: "Purpose must be at least 3 characters." });
  if (!Number.isInteger(attendees) || attendees < 1) {
    return res.status(400).json({ error: "Enter a valid number of attendees." });
  }

  const result = await db.transaction(async tx => {
    const room = await tx.get(
      `SELECT * FROM rooms WHERE id=? AND active=1${db.forUpdate}`,
      [roomId]
    );
    if (!room) return { error: "Room not found.", status: 404 };
    if (attendees > room.capacity) {
      return { error: `This room holds up to ${room.capacity} people.`, status: 400 };
    }
    if (await findConflict(tx, roomId, date, startTime, endTime)) {
      return { error: "This room is already booked for the selected time.", status: 409 };
    }
    const inserted = await tx.get(`
      INSERT INTO reservations
        (user_id,room_id,date,start_time,end_time,purpose,attendees,status)
      VALUES (?,?,?,?,?,?,?, 'confirmed')
      RETURNING id
    `, [req.user.id, roomId, date, startTime, endTime, purpose, attendees]);
    const subject = `Room booking confirmed - ${room.name}`;
    const body = `${room.name}, ${room.building}, ${date}, ${startTime}-${endTime}. Purpose: ${purpose}`;
    await tx.run(
      "INSERT INTO mail_logs (user_id,reservation_id,to_email,subject,body,status) VALUES (?,?,?,?,?,?)",
      [req.user.id, inserted.id, req.user.email, subject, body, "queued"]
    );
    return { reservationId: inserted.id };
  });
  if (result.error) return res.status(result.status).json({ error: result.error });

  const reservation = await db.get(`
    SELECT r.*, rm.name AS room_name, rm.building
    FROM reservations r JOIN rooms rm ON rm.id=r.room_id
    WHERE r.id=?`, [result.reservationId]);
  res.status(201).json({ reservation, message: "Room booked successfully." });
}));

app.get("/api/reservations", requireAuth, asyncRoute(async (req, res) => {
  let sql = `
    SELECT r.*, rm.name AS room_name, rm.building, rm.floor
    FROM reservations r JOIN rooms rm ON rm.id=r.room_id`;
  const params = [];
  if (req.user.role !== "admin") {
    sql += " WHERE r.user_id=?";
    params.push(req.user.id);
  }
  sql += " ORDER BY r.date DESC,r.start_time DESC";
  res.json({ reservations: await db.all(sql, params) });
}));

app.patch("/api/reservations/:id", requireAuth, asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const reservation = await db.get("SELECT * FROM reservations WHERE id=?", [id]);
  if (!reservation) return res.status(404).json({ error: "Reservation not found." });
  if (req.user.role !== "admin" && reservation.user_id !== req.user.id) {
    return res.status(403).json({ error: "You cannot modify this reservation." });
  }
  if (req.body.status && !["confirmed", "cancelled", "completed"].includes(req.body.status)) {
    return res.status(400).json({ error: "Invalid reservation status." });
  }
  if (req.body.status) {
    await db.run("UPDATE reservations SET status=? WHERE id=?", [req.body.status, id]);
  } else {
    const date = String(req.body.date || reservation.date);
    const startTime = String(req.body.startTime || reservation.start_time);
    const endTime = String(req.body.endTime || reservation.end_time);
    const purpose = String(req.body.purpose || reservation.purpose).trim();
    const attendees = Number(req.body.attendees || reservation.attendees);
    if (!validDate(date) || parseTime(startTime) === null || parseTime(endTime) === null || parseTime(endTime) <= parseTime(startTime)) {
      return res.status(400).json({ error: "Enter valid date and time values." });
    }
    if (purpose.length < 3) return res.status(400).json({ error: "Purpose must be at least 3 characters." });
    const room = await db.get("SELECT capacity FROM rooms WHERE id=?", [reservation.room_id]);
    if (!Number.isInteger(attendees) || attendees < 1 || attendees > room.capacity) {
      return res.status(400).json({ error: `Attendees must be between 1 and ${room.capacity}.` });
    }
    const updated = await db.transaction(async tx => {
      await tx.get(`SELECT id FROM rooms WHERE id=?${db.forUpdate}`, [reservation.room_id]);
      if (await findConflict(tx, reservation.room_id, date, startTime, endTime, id)) return false;
      await tx.run(`
        UPDATE reservations SET date=?,start_time=?,end_time=?,purpose=?,attendees=?
        WHERE id=?`, [date, startTime, endTime, purpose, attendees, id]);
      return true;
    });
    if (!updated) return res.status(409).json({ error: "This time overlaps another confirmed booking." });
  }
  res.json({ reservation: await db.get("SELECT * FROM reservations WHERE id=?", [id]) });
}));

app.delete("/api/reservations/:id", requireAuth, asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const reservation = await db.get("SELECT * FROM reservations WHERE id=?", [id]);
  if (!reservation) return res.status(404).json({ error: "Reservation not found." });
  if (req.user.role !== "admin" && reservation.user_id !== req.user.id) {
    return res.status(403).json({ error: "You cannot cancel this reservation." });
  }
  await db.run("UPDATE reservations SET status='cancelled' WHERE id=?", [id]);
  res.json({ ok: true });
}));

app.get("/api/admin/stats", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const [rooms, users, reservations, confirmed] = await Promise.all([
    db.get("SELECT COUNT(*) AS count FROM rooms WHERE active=1"),
    db.get("SELECT COUNT(*) AS count FROM users"),
    db.get("SELECT COUNT(*) AS count FROM reservations"),
    db.get("SELECT COUNT(*) AS count FROM reservations WHERE status='confirmed'")
  ]);
  res.json({
    rooms: Number(rooms.count),
    users: Number(users.count),
    reservations: Number(reservations.count),
    confirmed: Number(confirmed.count)
  });
}));

app.get("/api/admin/rooms", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  res.json({ rooms: await db.all("SELECT * FROM rooms ORDER BY building,name") });
}));

app.post("/api/admin/rooms", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const body = req.body;
  const name = String(body.name || "").trim();
  const building = String(body.building || "").trim();
  const floor = String(body.floor || "").trim();
  const capacity = Number(body.capacity);
  if (!name || !building || !floor || !Number.isInteger(capacity) || capacity < 1) {
    return res.status(400).json({ error: "Name, building, floor and a valid capacity are required." });
  }
  const inserted = await db.get(`
    INSERT INTO rooms (name,building,floor,capacity,equipment,description,active)
    VALUES (?,?,?,?,?,?,1) RETURNING id`,
  [name, building, floor, capacity, String(body.equipment || "").trim(), String(body.description || "").trim()]);
  res.status(201).json({ room: await db.get("SELECT * FROM rooms WHERE id=?", [inserted.id]) });
}));

app.patch("/api/admin/rooms/:id", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const room = await db.get("SELECT * FROM rooms WHERE id=?", [req.params.id]);
  if (!room) return res.status(404).json({ error: "Room not found." });
  const values = {
    name: String(req.body.name ?? room.name).trim(),
    building: String(req.body.building ?? room.building).trim(),
    floor: String(req.body.floor ?? room.floor).trim(),
    capacity: Number(req.body.capacity ?? room.capacity),
    equipment: String(req.body.equipment ?? room.equipment).trim(),
    description: String(req.body.description ?? room.description).trim(),
    active: req.body.active === undefined ? room.active : (req.body.active ? 1 : 0)
  };
  if (!values.name || !values.building || !values.floor || !Number.isInteger(values.capacity) || values.capacity < 1) {
    return res.status(400).json({ error: "Invalid room details." });
  }
  await db.run(`
    UPDATE rooms SET name=?,building=?,floor=?,capacity=?,equipment=?,description=?,active=? WHERE id=?`,
  [values.name, values.building, values.floor, values.capacity, values.equipment, values.description, values.active, room.id]);
  res.json({ room: await db.get("SELECT * FROM rooms WHERE id=?", [room.id]) });
}));

app.delete("/api/admin/rooms/:id", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const room = await db.get("SELECT * FROM rooms WHERE id=?", [req.params.id]);
  if (!room) return res.status(404).json({ error: "Room not found." });
  await db.run("UPDATE rooms SET active=0 WHERE id=?", [room.id]);
  res.json({ ok: true });
}));

app.get("/api/admin/users", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  res.json({ users: await db.all("SELECT id,name,email,role,created_at FROM users ORDER BY id") });
}));

app.use("/api", (req, res) => res.status(404).json({ error: "API endpoint not found." }));
app.get("*", (req, res) => res.sendFile(path.join(staticDirectory, "index.html")));
app.use((error, req, res, next) => {
  console.error("API request failed:", error);
  if (res.headersSent) return next(error);
  res.status(500).json({ error: "An unexpected server error occurred." });
});

async function start() {
  await ensureDatabaseReady();
  return app.listen(PORT, () => {
    console.log(`Room booking app running at http://localhost:${PORT}`);
  });
}

if (require.main === module) {
  start().catch(async error => {
    console.error("Application startup failed:", error);
    await db.close();
    process.exitCode = 1;
  });
}

module.exports = { app, start };

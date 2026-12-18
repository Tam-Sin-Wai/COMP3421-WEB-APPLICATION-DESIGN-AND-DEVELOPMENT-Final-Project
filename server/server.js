const express = require("express");
const crypto = require("crypto");
const path = require("path");
const { db, initializeDatabase, supabase } = require("./database");
const { sendBookingConfirmation } = require("./email");
const {
  CLOSING_MINUTE,
  OPENING_MINUTE,
  SLOT_MINUTES,
  findNextBookableSlots,
  getHongKongDateTime,
  isBookableStartInFuture
} = require("./availability");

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

async function supabaseQuery(query) {
  const { data, error } = await query;
  if (error) {
    const failure = new Error(error.message);
    failure.code = error.code;
    throw failure;
  }
  return data;
}

async function getUser(req) {
  const token = getToken(req);
  if (!token) return null;
  if (db.isSupabase) {
    const session = await supabaseQuery(
      supabase
        .from("auth_sessions")
        .select("user:users(id,name,email,role)")
        .eq("token_hash", hashToken(token))
        .gt("expires_at", new Date().toISOString())
        .maybeSingle()
    );
    return session ? session.user : null;
  }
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
  if (db.isSupabase) {
    await supabaseQuery(supabase.from("auth_sessions").delete().lte("expires_at", now.toISOString()));
    await supabaseQuery(supabase.from("auth_sessions").insert({
      token_hash: hashToken(token),
      user_id: user.id,
      expires_at: expiresAt
    }));
    return token;
  }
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
      if (process.env.NODE_ENV === "production" && !db.isPostgres && !db.isSupabase) {
        throw new Error("Configure Supabase URL and server-side secret key, or DATABASE_URL, in production.");
      }
      await initializeDatabase();
      if (db.isSupabase) {
        const { count, error } = await supabase.from("users").select("id", { count: "exact", head: true });
        if (error) throw new Error(`Supabase user count failed: ${error.message}`);
        const seed = require("./seed");
        if (count === 0) await seed();
        else await seed.ensureSeedRooms();
      } else {
        const userCount = await db.get("SELECT COUNT(*) AS count FROM users");
        const seed = require("./seed");
        if (Number(userCount.count) === 0) await seed();
        else await seed.ensureSeedRooms();
      }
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

async function addNextBookableSlots(rooms, now = new Date()) {
  if (!rooms.length) return rooms;
  const today = getHongKongDateTime(now).date;
  let reservations;
  if (db.isSupabase) {
    reservations = [];
    const roomIds = rooms.map(room => room.id);
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const page = await supabaseQuery(
        supabase.from("reservations")
          .select("room_id,date,start_time,end_time")
          .in("room_id", roomIds)
          .eq("status", "confirmed")
          .gte("date", today)
          .order("date")
          .order("start_time")
          .range(offset, offset + pageSize - 1)
      );
      reservations.push(...page);
      if (page.length < pageSize) break;
    }
  } else {
    reservations = await db.all(`
      SELECT room_id,date,start_time,end_time
      FROM reservations
      WHERE status='confirmed' AND date >= ?
      ORDER BY date,start_time`, [today]);
  }
  return findNextBookableSlots(rooms, reservations, now);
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

async function getReservation(id) {
  if (db.isSupabase) {
    return supabaseQuery(supabase.from("reservations").select("*").eq("id", id).maybeSingle());
  }
  return db.get("SELECT * FROM reservations WHERE id=?", [id]);
}

function isUniqueViolation(error) {
  return error.code === "23505" || error.code === "SQLITE_CONSTRAINT_UNIQUE";
}

async function setBookingEmailStatus(reservationId, status) {
  if (db.isSupabase) {
    await supabaseQuery(
      supabase.from("mail_logs").update({ status }).eq("reservation_id", reservationId)
    );
    return;
  }
  await db.run("UPDATE mail_logs SET status=? WHERE reservation_id=?", [status, reservationId]);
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
    if (db.isSupabase) {
      const user = await supabaseQuery(
        supabase.from("users")
          .insert({ name, email, password_hash: passwordHash, role: "student" })
          .select("id,name,email,role")
          .single()
      );
      const token = await createSession(user);
      return res.status(201).json({ user, token });
    }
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
  const user = db.isSupabase
    ? await supabaseQuery(supabase.from("users").select("*").eq("email", email).maybeSingle())
    : await db.get("SELECT * FROM users WHERE email=?", [email]);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: "Incorrect email or password." });
  }
  const safeUser = { id: user.id, name: user.name, email: user.email, role: user.role };
  const token = await createSession(safeUser);
  res.json({ token, user: safeUser });
}));

app.post("/api/auth/logout", requireAuth, asyncRoute(async (req, res) => {
  if (db.isSupabase) {
    await supabaseQuery(supabase.from("auth_sessions").delete().eq("token_hash", hashToken(getToken(req))));
  } else {
    await db.run("DELETE FROM auth_sessions WHERE token_hash=?", [hashToken(getToken(req))]);
  }
  res.json({ ok: true });
}));

app.get("/api/auth/me", requireAuth, (req, res) => res.json({ user: req.user }));

app.get("/api/rooms", asyncRoute(async (req, res) => {
  const search = String(req.query.search || "").trim();
  const capacity = Number.parseInt(req.query.capacity, 10);
  const date = String(req.query.date || "");
  const startTime = String(req.query.startTime || "");
  const endTime = String(req.query.endTime || "");
  const hasAvailabilityFilter = Boolean(date || startTime || endTime);
  let availabilityStartMinutes;
  let availabilityEndMinutes;
  if (hasAvailabilityFilter) {
    if (!date || !startTime || !endTime || !validDate(date)) {
      return res.status(400).json({ error: "Choose a date, start time, and end time to search availability." });
    }
    availabilityStartMinutes = parseTime(startTime);
    availabilityEndMinutes = parseTime(endTime);
    if (availabilityStartMinutes === null || availabilityEndMinutes === null ||
      availabilityEndMinutes <= availabilityStartMinutes) {
      return res.status(400).json({ error: "Choose a valid start and end time." });
    }
    if (availabilityStartMinutes < OPENING_MINUTE || availabilityEndMinutes > CLOSING_MINUTE) {
      return res.status(400).json({ error: "Bookings are available from 08:30 to 22:30." });
    }
    const now = new Date();
    const today = getHongKongDateTime(now).date;
    if (date < today) {
      return res.status(400).json({ error: "Bookings must start from today." });
    }
    if (date === today && !isBookableStartInFuture(date, startTime, now)) {
      return res.status(400).json({ error: "Choose a start time that has not passed." });
    }
  }

  let rooms;
  if (db.isSupabase) {
    rooms = await supabaseQuery(
      supabase.from("rooms").select("*").eq("active", 1).order("name")
    );
    if (search) {
      const needle = search.toLocaleLowerCase();
      rooms = rooms.filter(room =>
        [room.name, room.equipment].some(value =>
          String(value).toLocaleLowerCase().includes(needle)
        )
      );
    }
    if (Number.isInteger(capacity) && capacity > 0) {
      rooms = rooms.filter(room => room.capacity >= capacity);
    }
  } else {
    let sql = "SELECT * FROM rooms WHERE active=1";
    const params = [];
    if (search) {
      sql += " AND (LOWER(name) LIKE LOWER(?) OR LOWER(equipment) LIKE LOWER(?))";
      params.push(`%${search}%`, `%${search}%`);
    }
    if (Number.isInteger(capacity) && capacity > 0) {
      sql += " AND capacity >= ?";
      params.push(capacity);
    }
    sql += " ORDER BY name";
    rooms = await db.all(sql, params);
  }

  if (hasAvailabilityFilter && rooms.length) {
    const reservations = db.isSupabase
      ? await supabaseQuery(
        supabase.from("reservations")
          .select("room_id,start_time,end_time")
          .eq("date", date)
          .eq("status", "confirmed")
      )
      : await db.all(
        "SELECT room_id,start_time,end_time FROM reservations WHERE date=? AND status='confirmed'",
        [date]
      );
    rooms = rooms.filter(room => !reservations.some(reservation =>
      String(reservation.room_id) === String(room.id) &&
      parseTime(String(reservation.start_time).slice(0, 5)) < availabilityEndMinutes &&
      parseTime(String(reservation.end_time).slice(0, 5)) > availabilityStartMinutes
    ));
  }

  res.json({ rooms: await addNextBookableSlots(rooms) });
}));

app.get("/api/rooms/:id/availability", asyncRoute(async (req, res) => {
  const roomId = Number(req.params.id);
  const date = String(req.query.date || "");
  if (!validDate(date)) return res.status(400).json({ error: "Choose a valid date." });
  if (db.isSupabase) {
    const now = new Date();
    const room = await supabaseQuery(
      supabase.from("rooms").select("*").eq("id", roomId).eq("active", 1).maybeSingle()
    );
    if (!room) return res.status(404).json({ error: "Room not found." });
    const occupied = await supabaseQuery(
      supabase.from("reservations")
        .select("start_time,end_time")
        .eq("room_id", roomId)
        .eq("date", date)
        .eq("status", "confirmed")
        .order("start_time")
    );
    const slots = [];
    for (let minutes = OPENING_MINUTE; minutes + SLOT_MINUTES <= CLOSING_MINUTE; minutes += SLOT_MINUTES) {
      const start = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
      const endMinutes = minutes + 60;
      const end = `${String(Math.floor(endMinutes / 60)).padStart(2, "0")}:${String(endMinutes % 60).padStart(2, "0")}`;
      slots.push({
        start,
        end,
        available: isBookableStartInFuture(date, start, now) &&
          !occupied.some(item => item.start_time < end && item.end_time > start)
      });
    }
    return res.json({ room, slots, occupied });
  }
  const room = await db.get("SELECT * FROM rooms WHERE id=? AND active=1", [roomId]);
  if (!room) return res.status(404).json({ error: "Room not found." });
  const occupied = await db.all(
    "SELECT start_time,end_time FROM reservations WHERE room_id=? AND date=? AND status='confirmed' ORDER BY start_time",
    [roomId, date]
  );
  const slots = [];
  const now = new Date();
  for (let minutes = OPENING_MINUTE; minutes + SLOT_MINUTES <= CLOSING_MINUTE; minutes += SLOT_MINUTES) {
    const start = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const endMinutes = minutes + 60;
    const end = `${String(Math.floor(endMinutes / 60)).padStart(2, "0")}:${String(endMinutes % 60).padStart(2, "0")}`;
    const available = isBookableStartInFuture(date, start, now) &&
      !occupied.some(item => item.start_time < end && item.end_time > start);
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
  const now = new Date();
  const today = getHongKongDateTime(now).date;
  if (date < today) {
    return res.status(400).json({ error: "Bookings must start from today." });
  }
  const startMinutes = parseTime(startTime);
  const endMinutes = parseTime(endTime);
  if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
    return res.status(400).json({ error: "Choose a valid start and end time." });
  }
  if (startMinutes < OPENING_MINUTE || endMinutes > CLOSING_MINUTE) {
    return res.status(400).json({ error: "Bookings are available from 08:30 to 22:30." });
  }
  if (date === today && !isBookableStartInFuture(date, startTime, now)) {
    return res.status(400).json({ error: "Choose a start time that has not passed." });
  }
  if (purpose.length < 3) return res.status(400).json({ error: "Purpose must be at least 3 characters." });
  if (!Number.isInteger(attendees) || attendees < 1) {
    return res.status(400).json({ error: "Enter a valid number of attendees." });
  }

  let reservationId;
  if (db.isSupabase) {
    const result = await supabaseQuery(supabase.rpc("create_room_reservation", {
      p_user_id: Number(req.user.id),
      p_room_id: roomId,
      p_date: date,
      p_start_time: startTime,
      p_end_time: endTime,
      p_purpose: purpose,
      p_attendees: attendees
    }));
    if (result.error) {
      const failures = {
        room_not_found: [404, "Room not found."],
        capacity_exceeded: [400, `This room holds up to ${result.capacity} people.`],
        booking_conflict: [409, "This room is already booked for the selected time."],
        outside_booking_hours: [400, "Bookings are available from 08:30 to 22:30."]
      };
      const failure = failures[result.error];
      if (failure) return res.status(failure[0]).json({ error: failure[1] });
      throw new Error("Supabase could not create the reservation.");
    }
    reservationId = result.reservation_id;
  } else {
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
      const body = `${room.name}, ${date}, ${startTime}-${endTime}. Purpose: ${purpose}`;
      await tx.run(
        "INSERT INTO mail_logs (user_id,reservation_id,to_email,subject,body,status) VALUES (?,?,?,?,?,?)",
        [req.user.id, inserted.id, req.user.email, subject, body, "queued"]
      );
      return { reservationId: inserted.id };
    });
    if (result.error) return res.status(result.status).json({ error: result.error });
    reservationId = result.reservationId;
  }

  const reservation = db.isSupabase
    ? await supabaseQuery(
      supabase.from("reservations")
        .select("*,room:rooms(name)")
        .eq("id", reservationId)
        .single()
    ).then(row => ({ ...row, room_name: row.room.name }))
    : await db.get(`
      SELECT r.*, rm.name AS room_name
      FROM reservations r JOIN rooms rm ON rm.id=r.room_id
      WHERE r.id=?`, [reservationId]);
  let email = {
    sent: false,
    message: "Booking confirmed, but the confirmation email could not be sent."
  };
  try {
    await sendBookingConfirmation({
      to: req.user.email,
      name: req.user.name,
      roomName: reservation.room_name,
      date: reservation.date,
      startTime: reservation.start_time,
      endTime: reservation.end_time,
      attendees: reservation.attendees,
      purpose: reservation.purpose
    });
    email = {
      sent: true,
      message: `Confirmation email sent to ${req.user.email}.`
    };
  } catch (error) {
    console.error("Booking confirmation email delivery failed:", error.code || "SMTP_ERROR");
    if (error.code === "SMTP_NOT_CONFIGURED") {
      email.message = "Booking confirmed, but email delivery is not configured. Check SMTP settings.";
    }
  }
  try {
    await setBookingEmailStatus(reservationId, email.sent ? "sent" : "failed");
  } catch (error) {
    console.error("Could not update booking email status:", error);
    email.message += " The email delivery status could not be recorded.";
  }
  res.status(201).json({ reservation, message: "Room booked successfully.", email });
}));

app.get("/api/reservations", requireAuth, asyncRoute(async (req, res) => {
  if (db.isSupabase) {
    let query = supabase.from("reservations")
      .select("*,room:rooms(name)")
      .order("date", { ascending: false })
      .order("start_time", { ascending: false });
    if (req.user.role !== "admin") query = query.eq("user_id", req.user.id);
    const rows = await supabaseQuery(query);
    const reservations = rows.map(row => ({
      ...row,
      room_name: row.room.name
    }));
    return res.json({ reservations });
  }
  let sql = `
    SELECT r.*, rm.name AS room_name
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
  const reservation = await getReservation(id);
  if (!reservation) return res.status(404).json({ error: "Reservation not found." });
  if (req.user.role !== "admin" && reservation.user_id !== req.user.id) {
    return res.status(403).json({ error: "You cannot modify this reservation." });
  }
  if (req.body.status && !["confirmed", "cancelled", "completed"].includes(req.body.status)) {
    return res.status(400).json({ error: "Invalid reservation status." });
  }
  if (req.body.status) {
    if (db.isSupabase) {
      await supabaseQuery(supabase.from("reservations").update({ status: req.body.status }).eq("id", id));
    } else {
      await db.run("UPDATE reservations SET status=? WHERE id=?", [req.body.status, id]);
    }
  } else {
    const date = String(req.body.date || reservation.date);
    const startTime = String(req.body.startTime || reservation.start_time);
    const endTime = String(req.body.endTime || reservation.end_time);
    const purpose = String(req.body.purpose || reservation.purpose).trim();
    const attendees = Number(req.body.attendees || reservation.attendees);
    const startMinutes = parseTime(startTime);
    const endMinutes = parseTime(endTime);
    if (!validDate(date) || startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
      return res.status(400).json({ error: "Enter valid date and time values." });
    }
    if (startMinutes < OPENING_MINUTE || endMinutes > CLOSING_MINUTE) {
      return res.status(400).json({ error: "Bookings are available from 08:30 to 22:30." });
    }
    if (purpose.length < 3) return res.status(400).json({ error: "Purpose must be at least 3 characters." });
    const room = db.isSupabase
      ? await supabaseQuery(supabase.from("rooms").select("capacity").eq("id", reservation.room_id).single())
      : await db.get("SELECT capacity FROM rooms WHERE id=?", [reservation.room_id]);
    if (!Number.isInteger(attendees) || attendees < 1 || attendees > room.capacity) {
      return res.status(400).json({ error: `Attendees must be between 1 and ${room.capacity}.` });
    }
    const updated = db.isSupabase
      ? await supabaseQuery(supabase.rpc("update_room_reservation", {
        p_reservation_id: id,
        p_room_id: Number(reservation.room_id),
        p_date: date,
        p_start_time: startTime,
        p_end_time: endTime,
        p_purpose: purpose,
        p_attendees: attendees
      }))
      : await db.transaction(async tx => {
        await tx.get(`SELECT id FROM rooms WHERE id=?${db.forUpdate}`, [reservation.room_id]);
        if (await findConflict(tx, reservation.room_id, date, startTime, endTime, id)) return false;
        await tx.run(`
          UPDATE reservations SET date=?,start_time=?,end_time=?,purpose=?,attendees=?
          WHERE id=?`, [date, startTime, endTime, purpose, attendees, id]);
        return true;
      });
    if (!updated) return res.status(409).json({ error: "This time overlaps another confirmed booking." });
  }
  res.json({ reservation: await getReservation(id) });
}));

app.delete("/api/reservations/:id", requireAuth, asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const reservation = await getReservation(id);
  if (!reservation) return res.status(404).json({ error: "Reservation not found." });
  if (req.user.role !== "admin" && reservation.user_id !== req.user.id) {
    return res.status(403).json({ error: "You cannot cancel this reservation." });
  }
  if (db.isSupabase) {
    await supabaseQuery(supabase.from("reservations").update({ status: "cancelled" }).eq("id", id));
  } else {
    await db.run("UPDATE reservations SET status='cancelled' WHERE id=?", [id]);
  }
  res.json({ ok: true });
}));

app.get("/api/admin/stats", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (db.isSupabase) {
    const [rooms, users, reservations, confirmed] = await Promise.all([
      supabase.from("rooms").select("id", { count: "exact", head: true }).eq("active", 1),
      supabase.from("users").select("id", { count: "exact", head: true }),
      supabase.from("reservations").select("id", { count: "exact", head: true }),
      supabase.from("reservations").select("id", { count: "exact", head: true }).eq("status", "confirmed")
    ]);
    for (const result of [rooms, users, reservations, confirmed]) {
      if (result.error) throw new Error(`Supabase stats query failed: ${result.error.message}`);
    }
    return res.json({
      rooms: rooms.count || 0,
      users: users.count || 0,
      reservations: reservations.count || 0,
      confirmed: confirmed.count || 0
    });
  }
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
  if (db.isSupabase) {
    const rooms = await supabaseQuery(supabase.from("rooms").select("*").order("name"));
    return res.json({ rooms });
  }
  res.json({ rooms: await db.all("SELECT * FROM rooms ORDER BY name") });
}));

app.post("/api/admin/rooms", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const body = req.body;
  const name = String(body.name || "").trim();
  const capacity = Number(body.capacity);
  if (!name || !Number.isInteger(capacity) || capacity < 1) {
    return res.status(400).json({ error: "Name and a valid capacity are required." });
  }
  const values = {
    name,
    capacity,
    equipment: String(body.equipment || "").trim(),
    description: String(body.description || "").trim(),
    active: 1
  };
  if (db.isSupabase) {
    const room = await supabaseQuery(supabase.from("rooms").insert(values).select("*").single());
    return res.status(201).json({ room });
  }
  const inserted = await db.get(`
    INSERT INTO rooms (name,capacity,equipment,description,active)
    VALUES (?,?,?,?,1) RETURNING id`,
  [name, capacity, values.equipment, values.description]);
  res.status(201).json({ room: await db.get("SELECT * FROM rooms WHERE id=?", [inserted.id]) });
}));

app.patch("/api/admin/rooms/:id", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const room = db.isSupabase
    ? await supabaseQuery(supabase.from("rooms").select("*").eq("id", req.params.id).maybeSingle())
    : await db.get("SELECT * FROM rooms WHERE id=?", [req.params.id]);
  if (!room) return res.status(404).json({ error: "Room not found." });
  const values = {
    name: String(req.body.name ?? room.name).trim(),
    capacity: Number(req.body.capacity ?? room.capacity),
    equipment: String(req.body.equipment ?? room.equipment).trim(),
    description: String(req.body.description ?? room.description).trim(),
    active: req.body.active === undefined ? room.active : (req.body.active ? 1 : 0)
  };
  if (!values.name || !Number.isInteger(values.capacity) || values.capacity < 1) {
    return res.status(400).json({ error: "Invalid room details." });
  }
  if (db.isSupabase) {
    const updated = await supabaseQuery(supabase.from("rooms").update(values).eq("id", room.id).select("*").single());
    return res.json({ room: updated });
  }
  await db.run(`
    UPDATE rooms SET name=?,capacity=?,equipment=?,description=?,active=? WHERE id=?`,
  [values.name, values.capacity, values.equipment, values.description, values.active, room.id]);
  res.json({ room: await db.get("SELECT * FROM rooms WHERE id=?", [room.id]) });
}));

app.delete("/api/admin/rooms/:id", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const room = db.isSupabase
    ? await supabaseQuery(supabase.from("rooms").select("*").eq("id", req.params.id).maybeSingle())
    : await db.get("SELECT * FROM rooms WHERE id=?", [req.params.id]);
  if (!room) return res.status(404).json({ error: "Room not found." });
  if (db.isSupabase) {
    await supabaseQuery(supabase.from("rooms").update({ active: 0 }).eq("id", room.id));
  } else {
    await db.run("UPDATE rooms SET active=0 WHERE id=?", [room.id]);
  }
  res.json({ ok: true });
}));

app.get("/api/admin/reservations", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const search = String(req.query.search || "").trim().toLocaleLowerCase();
  if (db.isSupabase) {
    const rows = await supabaseQuery(
      supabase.from("reservations")
        .select("*,room:rooms(name),user:users(name,email)")
        .order("date", { ascending: false })
        .order("start_time", { ascending: false })
    );
    const reservations = rows
      .map(({ room, user, ...reservation }) => ({
        ...reservation,
        room_name: room.name,
        user_name: user.name,
        user_email: user.email
      }))
      .filter(reservation => !search || [
        reservation.room_name,
        reservation.user_name,
        reservation.user_email
      ].some(value => String(value).toLocaleLowerCase().includes(search)));
    return res.json({ reservations });
  }

  let sql = `
    SELECT r.*, rm.name AS room_name, u.name AS user_name, u.email AS user_email
    FROM reservations r
    JOIN rooms rm ON rm.id=r.room_id
    JOIN users u ON u.id=r.user_id`;
  const params = [];
  if (search) {
    sql += ` WHERE LOWER(rm.name) LIKE LOWER(?)
      OR LOWER(u.name) LIKE LOWER(?)
      OR LOWER(u.email) LIKE LOWER(?)`;
    const pattern = `%${search}%`;
    params.push(pattern, pattern, pattern);
  }
  sql += " ORDER BY r.date DESC,r.start_time DESC";
  res.json({ reservations: await db.all(sql, params) });
}));

app.delete("/api/admin/reservations/:id", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ error: "Invalid booking ID." });
  }
  const reservation = await getReservation(id);
  if (!reservation) return res.status(404).json({ error: "Booking not found." });

  if (db.isSupabase) {
    await supabaseQuery(supabase.from("reservations").delete().eq("id", id));
  } else {
    await db.run("DELETE FROM reservations WHERE id=?", [id]);
  }
  res.json({ ok: true });
}));

app.get("/api/admin/users", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (db.isSupabase) {
    const users = await supabaseQuery(
      supabase.from("users").select("id,name,email,role,created_at").order("id")
    );
    return res.json({ users });
  }
  res.json({ users: await db.all("SELECT id,name,email,role,created_at FROM users ORDER BY id") });
}));

app.use("/api", (req, res) => res.status(404).json({ error: "API endpoint not found." }));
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

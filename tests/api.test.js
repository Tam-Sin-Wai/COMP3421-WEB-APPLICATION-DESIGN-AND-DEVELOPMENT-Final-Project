const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const net = require("net");
const path = require("path");
const Database = require("better-sqlite3");
const { findNextBookableSlots, isBookableStartInFuture } = require("../server/availability");
const { postgresSql } = require("../server/sql");

const testDb = path.join(process.cwd(), "database", "test.db");
const emailConfigTestDb = path.join(process.cwd(), "database", "email-config-test.db");
const sessionTestDb = path.join(process.cwd(), "database", "session-test.db");
const roomUpgradeTestDb = path.join(process.cwd(), "database", "room-upgrade-test.db");
const baseUrl = "http://127.0.0.1:3011";

test("PostgreSQL placeholders are translated to numbered parameters", () => {
  assert.equal(
    postgresSql("SELECT * FROM rooms WHERE id=? AND active=?"),
    "SELECT * FROM rooms WHERE id=$1 AND active=$2"
  );
});

test("next bookable slots use Hong Kong time and skip occupied hours", () => {
  const rooms = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const reservations = [
    { room_id: 1, date: "2026-12-18", start_time: "11:30", end_time: "12:30" },
    { room_id: 1, date: "2026-12-18", start_time: "12:30", end_time: "13:30" },
    { room_id: 3, date: "2026-12-18", start_time: "08:30", end_time: "22:30" }
  ];
  const now = new Date("2026-12-18T02:30:45.000Z");
  const next = findNextBookableSlots(rooms, reservations, now);

  assert.deepEqual(next.map(room => room.next_bookable), [
    { date: "2026-12-18", start_time: "13:30", end_time: "14:30" },
    { date: "2026-12-18", start_time: "11:30", end_time: "12:30" },
    { date: "2026-12-19", start_time: "08:30", end_time: "09:30" }
  ]);
  assert.equal(isBookableStartInFuture("2026-12-18", "10:00", now), false);
  assert.equal(isBookableStartInFuture("2026-12-18", "11:00", now), true);

  const afterLastStart = findNextBookableSlots(rooms, reservations, new Date("2026-12-18T13:31:00.000Z"));
  assert.ok(afterLastStart.every(room => room.next_bookable.date === "2026-12-19"));
});

async function waitForServer(url) {
  for (let i = 0; i < 40; i++) {
    try {
      const response = await fetch(`${url}/api/rooms`);
      if (response.ok) return;
    } catch (_) {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("Test server did not start");
}

function startTestServer(port, dbPath, extraEnv = {}) {
  return spawn(process.execPath, ["server/server.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: dbPath,
      DATABASE_URL: "",
      NODE_ENV: "test",
      SUPABASE_URL: "",
      SUPABASE_SECRET_KEY: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      NEXT_PUBLIC_SUPABASE_URL: "",
      SMTP_HOST: "",
      SMTP_PORT: "",
      SMTP_USER: "",
      SMTP_PASSWORD: "",
      SMTP_FROM: "",
      SMTP_SECURE: "",
      ...extraEnv
    },
    stdio: "ignore"
  });
}

function stopTestServer(child) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise(resolve => {
    child.once("exit", resolve);
    child.kill();
  });
}

function startSmtpTestServer() {
  const messages = [];
  const server = net.createServer(socket => {
    socket.write("220 localhost ESMTP\r\n");
    let pending = "";
    let dataLines = [];
    let readingMessage = false;

    socket.on("data", chunk => {
      pending += chunk.toString();
      let lineEnd;
      while ((lineEnd = pending.indexOf("\n")) !== -1) {
        const line = pending.slice(0, lineEnd).replace(/\r$/, "");
        pending = pending.slice(lineEnd + 1);
        if (readingMessage) {
          if (line === ".") {
            readingMessage = false;
            messages.push(dataLines.join("\n"));
            dataLines = [];
            socket.write("250 2.0.0 Message accepted\r\n");
          } else {
            dataLines.push(line.startsWith("..") ? line.slice(1) : line);
          }
        } else if (/^(EHLO|HELO)\b/i.test(line)) {
          socket.write("250-localhost\r\n250 SIZE 10000000\r\n");
        } else if (/^(MAIL FROM:|RCPT TO:)/i.test(line)) {
          socket.write("250 2.1.0 OK\r\n");
        } else if (line.toUpperCase() === "DATA") {
          readingMessage = true;
          socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
        } else if (line.toUpperCase() === "QUIT") {
          socket.write("221 2.0.0 Bye\r\n");
          socket.end();
        } else {
          socket.write("250 2.0.0 OK\r\n");
        }
      }
    });
  });

  return new Promise(resolve => {
    server.listen(0, "127.0.0.1", () => resolve({
      messages,
      port: server.address().port,
      close: () => new Promise((closeResolve, closeReject) => {
        server.close(error => error ? closeReject(error) : closeResolve());
      })
    }));
  });
}

function removeTestDatabase(dbPath) {
  for (const suffix of ["", "-shm", "-wal"]) {
    fs.rmSync(`${dbPath}${suffix}`, { force: true });
  }
}

test("API login, rooms and conflict checks", async t => {
  removeTestDatabase(testDb);

  const smtp = await startSmtpTestServer();
  const child = startTestServer(3011, "./database/test.db", {
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(smtp.port),
    SMTP_FROM: "room-booking@example.test",
    SMTP_SECURE: "false"
  });
  t.after(async () => {
    await stopTestServer(child);
    await smtp.close();
    removeTestDatabase(testDb);
  });

  await waitForServer(baseUrl);

  const registerResponse = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "New Student",
      email: "New.Student@example.test",
      password: "student123"
    })
  });
  assert.equal(registerResponse.status, 201);
  assert.equal((await registerResponse.json()).user.email, "new.student@example.test");

  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "student@connect.polyu.hk", password: "student123" })
  });
  assert.equal(loginResponse.status, 200);
  const login = await loginResponse.json();
  assert.equal(login.user.role, "student");

  const roomsResponse = await fetch(`${baseUrl}/api/rooms`);
  assert.equal(roomsResponse.status, 200);
  const rooms = await roomsResponse.json();
  assert.ok(rooms.rooms.length >= 6);
  assert.ok(rooms.rooms.some(room => room.name === "AG206" && room.capacity === 100));
  assert.equal(rooms.rooms.filter(room => room.name === "TU201").length, 1);
  assert.equal(rooms.rooms.find(room => room.name === "TU201").capacity, 204);
  assert.match(rooms.rooms.find(room => room.name === "AG206").next_bookable.start_time, /^\d{2}:\d{2}$/);
  assert.equal("building" in rooms.rooms.find(room => room.name === "AG206"), false);
  assert.equal("floor" in rooms.rooms.find(room => room.name === "AG206"), false);

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const date = tomorrow.toISOString().slice(0, 10);
  const roomId = rooms.rooms.find(room => room.name === "PQ301").id;
  const availabilityResponse = await fetch(
    `${baseUrl}/api/rooms/${roomId}/availability?date=${encodeURIComponent(date)}`
  );
  const availability = await availabilityResponse.json();
  assert.equal(availability.slots[0].start, "08:30");
  assert.equal(availability.slots[availability.slots.length - 1].end, "22:30");

  const booking = {
    roomId,
    date,
    startTime: "12:30",
    endTime: "13:30",
    purpose: "Automated test booking",
    attendees: 2
  };
  for (const outsideHours of [
    { startTime: "08:00", endTime: "09:00" },
    { startTime: "22:00", endTime: "23:00" }
  ]) {
    const invalidBooking = await fetch(`${baseUrl}/api/reservations`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${login.token}`
      },
      body: JSON.stringify({ ...booking, ...outsideHours })
    });
    assert.equal(invalidBooking.status, 400);
  }

  const first = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${login.token}`
    },
    body: JSON.stringify(booking)
  });

  const firstBody = await first.json();
  assert.equal(first.status, 201, firstBody.error);
  assert.equal(firstBody.email.sent, true);
  assert.match(smtp.messages[0], /To: student@connect\.polyu\.hk/i);
  assert.match(smtp.messages[0], /Subject: Room booking confirmation/i);
  assert.match(smtp.messages[0], /Room: PQ301/);
  const mailDatabase = new Database(testDb);
  const mailLog = mailDatabase.prepare(
    "SELECT id,to_email,status FROM mail_logs WHERE reservation_id=?"
  ).get(firstBody.reservation.id);
  mailDatabase.close();
  const firstMailLogId = mailLog.id;
  assert.deepEqual(
    { to_email: mailLog.to_email, status: mailLog.status },
    { to_email: "student@connect.polyu.hk", status: "sent" }
  );

  const unavailableSearch = await fetch(
    `${baseUrl}/api/rooms?date=${date}&startTime=12%3A30&endTime=13%3A30`
  );
  assert.equal(unavailableSearch.status, 200);
  assert.equal((await unavailableSearch.json()).rooms.some(room => room.id === roomId), false);

  const adjacentSearch = await fetch(
    `${baseUrl}/api/rooms?date=${date}&startTime=13%3A30&endTime=14%3A30`
  );
  assert.equal(adjacentSearch.status, 200);
  assert.equal((await adjacentSearch.json()).rooms.some(room => room.id === roomId), true);

  const combinedSearch = await fetch(
    `${baseUrl}/api/rooms?capacity=100&date=${date}&startTime=13%3A00&endTime=14%3A00`
  );
  assert.equal(combinedSearch.status, 200);
  const combinedRooms = (await combinedSearch.json()).rooms;
  assert.ok(combinedRooms.every(room => room.capacity >= 100));
  assert.ok(combinedRooms.some(room => room.name === "TU201"));

  const incompleteSearch = await fetch(`${baseUrl}/api/rooms?date=${date}&startTime=13%3A30`);
  assert.equal(incompleteSearch.status, 400);

  const invalidTimeUpdate = await fetch(`${baseUrl}/api/reservations/${firstBody.reservation.id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${login.token}`
    },
    body: JSON.stringify({ startTime: "22:00", endTime: "23:00" })
  });
  assert.equal(invalidTimeUpdate.status, 400);

  const conflict = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${login.token}`
    },
    body: JSON.stringify(booking)
  });
  assert.equal(conflict.status, 409);

  const firstResult = firstBody.reservation;
  const cancel = await fetch(`${baseUrl}/api/reservations/${firstResult.id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${login.token}` }
  });
  assert.equal(cancel.status, 200);

  const availableAgain = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${login.token}`
    },
    body: JSON.stringify(booking)
  });
  assert.equal(availableAgain.status, 201);

  const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@polyu.edu.hk", password: "admin123" })
  });
  assert.equal(adminLogin.status, 200);
  const admin = await adminLogin.json();
  const forbiddenReservations = await fetch(`${baseUrl}/api/admin/reservations`, {
    headers: { Authorization: `Bearer ${login.token}` }
  });
  assert.equal(forbiddenReservations.status, 403);

  const adminReservationsResponse = await fetch(`${baseUrl}/api/admin/reservations`, {
    headers: { Authorization: `Bearer ${admin.token}` }
  });
  assert.equal(adminReservationsResponse.status, 200);
  const adminReservations = (await adminReservationsResponse.json()).reservations;
  const listedReservation = adminReservations.find(item => item.id === firstBody.reservation.id);
  assert.equal(listedReservation.user_name, "Student User");
  assert.equal(listedReservation.user_email, "student@connect.polyu.hk");

  const emailSearchResponse = await fetch(
    `${baseUrl}/api/admin/reservations?search=student%40connect.polyu.hk`,
    { headers: { Authorization: `Bearer ${admin.token}` } }
  );
  assert.equal(emailSearchResponse.status, 200);
  const emailSearch = (await emailSearchResponse.json()).reservations;
  assert.ok(emailSearch.length > 0);
  assert.ok(emailSearch.every(item => item.user_email === "student@connect.polyu.hk"));

  const roomSearchResponse = await fetch(
    `${baseUrl}/api/admin/reservations?search=PQ301`,
    { headers: { Authorization: `Bearer ${admin.token}` } }
  );
  assert.equal(roomSearchResponse.status, 200);
  const roomSearch = (await roomSearchResponse.json()).reservations;
  assert.ok(roomSearch.length > 0);
  assert.ok(roomSearch.every(item => item.room_name === "PQ301"));

  const forbiddenDelete = await fetch(
    `${baseUrl}/api/admin/reservations/${firstBody.reservation.id}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${login.token}` }
    }
  );
  assert.equal(forbiddenDelete.status, 403);

  const deleteReservation = await fetch(
    `${baseUrl}/api/admin/reservations/${firstBody.reservation.id}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${admin.token}` }
    }
  );
  assert.equal(deleteReservation.status, 200);
  assert.deepEqual(await deleteReservation.json(), { ok: true });

  const deletedReservation = await fetch(
    `${baseUrl}/api/admin/reservations/${firstBody.reservation.id}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${admin.token}` }
    }
  );
  assert.equal(deletedReservation.status, 404);
  const deleteDatabase = new Database(testDb);
  assert.equal(deleteDatabase.prepare(
    "SELECT id FROM reservations WHERE id=?"
  ).get(firstBody.reservation.id), undefined);
  assert.equal(deleteDatabase.prepare(
    "SELECT reservation_id FROM mail_logs WHERE id=?"
  ).get(firstMailLogId).reservation_id, null);
  deleteDatabase.close();

  const statsResponse = await fetch(`${baseUrl}/api/admin/stats`, {
    headers: { Authorization: `Bearer ${admin.token}` }
  });
  assert.equal(statsResponse.status, 200);

  const createRoom = await fetch(`${baseUrl}/api/admin/rooms`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${admin.token}`
    },
    body: JSON.stringify({
      name: "TEST101",
      capacity: 4
    })
  });
  assert.equal(createRoom.status, 201);
  const created = await createRoom.json();

  const updateRoom = await fetch(`${baseUrl}/api/admin/rooms/${created.room.id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${admin.token}`
    },
    body: JSON.stringify({ capacity: 5 })
  });
  assert.equal(updateRoom.status, 200);
  assert.equal((await updateRoom.json()).room.capacity, 5);

  const disableRoom = await fetch(`${baseUrl}/api/admin/rooms/${created.room.id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${admin.token}` }
  });
  assert.equal(disableRoom.status, 200);
});

test("existing databases receive real PolyU rooms without duplicate codes", async t => {
  removeTestDatabase(roomUpgradeTestDb);
  const legacyDb = new Database(roomUpgradeTestDb);
  legacyDb.exec(fs.readFileSync(path.join(process.cwd(), "database", "schema.sql"), "utf8"));
  legacyDb.exec(`
    ALTER TABLE rooms ADD COLUMN building TEXT NOT NULL DEFAULT '';
    ALTER TABLE rooms ADD COLUMN floor TEXT NOT NULL DEFAULT '';
  `);
  legacyDb.prepare(
    "INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)"
  ).run("Existing Student", "existing@polyu.edu.hk", "legacy-hash", "student");
  legacyDb.prepare(`
    INSERT INTO rooms (name,building,floor,capacity,equipment,description)
    VALUES (?,?,?,?,?,?)`
  ).run("TU201", "TU Building", "2/F", 6, "Monitor, Whiteboard", "Small seminar room");
  legacyDb.close();

  const url = "http://127.0.0.1:3014";
  const child = startTestServer(3014, "./database/room-upgrade-test.db");
  t.after(async () => {
    await stopTestServer(child);
    removeTestDatabase(roomUpgradeTestDb);
  });
  await waitForServer(url);

  const response = await fetch(`${url}/api/rooms`);
  assert.equal(response.status, 200);
  const { rooms } = await response.json();
  assert.ok(rooms.some(room => room.name === "Z209" && room.capacity === 493));
  assert.ok(rooms.some(room => room.name === "W208" && room.capacity === 78));
  assert.equal(rooms.filter(room => room.name === "TU201").length, 1);
  assert.equal(rooms.find(room => room.name === "TU201").capacity, 204);
  assert.equal("building" in rooms.find(room => room.name === "TU201"), false);
  assert.equal("floor" in rooms.find(room => room.name === "TU201"), false);
});

test("booking succeeds and reports when SMTP is not configured", async t => {
  removeTestDatabase(emailConfigTestDb);
  const url = "http://127.0.0.1:3015";
  const child = startTestServer(3015, "./database/email-config-test.db");
  t.after(async () => {
    await stopTestServer(child);
    removeTestDatabase(emailConfigTestDb);
  });
  await waitForServer(url);

  const loginResponse = await fetch(`${url}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "student@connect.polyu.hk", password: "student123" })
  });
  const { token } = await loginResponse.json();
  const roomsResponse = await fetch(`${url}/api/rooms`);
  const rooms = (await roomsResponse.json()).rooms;
  const room = rooms.find(item => item.name === "AG206");
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const bookingResponse = await fetch(`${url}/api/reservations`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      roomId: room.id,
      date: tomorrow.toISOString().slice(0, 10),
      startTime: "08:30",
      endTime: "09:30",
      purpose: "SMTP configuration test",
      attendees: 1
    })
  });
  assert.equal(bookingResponse.status, 201);
  const booking = await bookingResponse.json();
  assert.equal(booking.email.sent, false);
  assert.match(booking.email.message, /SMTP settings/);

  const mailDatabase = new Database(emailConfigTestDb);
  const mailLog = mailDatabase.prepare(
    "SELECT status FROM mail_logs WHERE reservation_id=?"
  ).get(booking.reservation.id);
  mailDatabase.close();
  assert.deepEqual(mailLog, { status: "failed" });
});

test("login sessions survive a restart and logout revokes them", async t => {
  removeTestDatabase(sessionTestDb);
  const url = "http://127.0.0.1:3012";
  let child = startTestServer(3012, "./database/session-test.db");
  t.after(async () => {
    await stopTestServer(child);
    removeTestDatabase(sessionTestDb);
  });
  await waitForServer(url);

  const loginResponse = await fetch(`${url}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "student@connect.polyu.hk", password: "student123" })
  });
  assert.equal(loginResponse.status, 200);
  const { token } = await loginResponse.json();

  await stopTestServer(child);
  child = startTestServer(3012, "./database/session-test.db");
  await waitForServer(url);

  const meResponse = await fetch(`${url}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(meResponse.status, 200);

  const logoutResponse = await fetch(`${url}/api/auth/logout`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(logoutResponse.status, 200);
  const revokedResponse = await fetch(`${url}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(revokedResponse.status, 401);
});

test("Supabase configuration uses the server-side Data API key", {
  skip: Number(process.versions.node.split(".")[0]) < 22
    ? "Supabase client and deployment runtime require Node.js 22+"
    : false
}, async t => {
  const apiKeySeen = [];
  const requestsSeen = [];
  const mockSupabase = http.createServer((req, res) => {
    apiKeySeen.push(req.headers.apikey);
    requestsSeen.push(`${req.method} ${req.url}`);
    res.setHeader("Content-Type", "application/json");
    if (req.method === "HEAD" && req.url.startsWith("/rest/v1/users")) {
      res.setHeader("Content-Range", "*/1");
      res.writeHead(200);
      return res.end();
    }
    if (req.method === "GET" && req.url.startsWith("/rest/v1/users")) {
      res.writeHead(200);
      return res.end("[]");
    }
    if (req.method === "GET" && req.url.startsWith("/rest/v1/rooms")) {
      res.writeHead(200);
      return res.end("[]");
    }
    res.writeHead(404);
    res.end(JSON.stringify({ message: "Unexpected mock request" }));
  });
  await new Promise(resolve => mockSupabase.listen(0, "127.0.0.1", resolve));
  const mockPort = mockSupabase.address().port;
  const appPort = 3013;
  const url = `http://127.0.0.1:${appPort}`;
  const child = spawn(process.execPath, ["server/server.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(appPort),
      DATABASE_URL: "",
      SUPABASE_URL: `http://127.0.0.1:${mockPort}`,
      SUPABASE_SECRET_KEY: "test-server-secret",
      SUPABASE_SERVICE_ROLE_KEY: "",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NODE_ENV: "test"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let serverOutput = "";
  child.stdout.on("data", chunk => { serverOutput += chunk.toString(); });
  child.stderr.on("data", chunk => { serverOutput += chunk.toString(); });
  t.after(async () => {
    await stopTestServer(child);
    await new Promise(resolve => mockSupabase.close(resolve));
  });

  try {
    await waitForServer(url);
  } catch (error) {
    throw new Error(`${error.message}; requests: ${requestsSeen.join(", ")}; server: ${serverOutput}`);
  }
  const response = await fetch(`${url}/api/rooms`);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).rooms, []);
  assert.ok(apiKeySeen.length > 0);
  assert.ok(apiKeySeen.every(key => key === "test-server-secret"));
});

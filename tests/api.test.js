const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { postgresSql } = require("../server/sql");

const testDb = path.join(process.cwd(), "database", "test.db");
const baseUrl = "http://127.0.0.1:3011";

test("PostgreSQL placeholders are translated to numbered parameters", () => {
  assert.equal(
    postgresSql("SELECT * FROM rooms WHERE id=? AND active=?"),
    "SELECT * FROM rooms WHERE id=$1 AND active=$2"
  );
});

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const response = await fetch(`${baseUrl}/api/rooms`);
      if (response.ok) return;
    } catch (_) {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("Test server did not start");
}

test("API login, rooms and conflict checks", async t => {
  fs.rmSync(testDb, { force: true });
  fs.rmSync(`${testDb}-shm`, { force: true });
  fs.rmSync(`${testDb}-wal`, { force: true });

  const child = spawn(process.execPath, ["server/server.js"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: "3011", DB_PATH: "./database/test.db", DATABASE_URL: "" },
    stdio: "ignore"
  });
  t.after(() => {
    if (child.pid) process.kill(child.pid);
  });

  await waitForServer();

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

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const date = tomorrow.toISOString().slice(0, 10);
  const booking = {
    roomId: 1,
    date,
    startTime: "12:30",
    endTime: "13:30",
    purpose: "Automated test booking",
    attendees: 2
  };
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
      building: "Test Building",
      floor: "1/F",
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

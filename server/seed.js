const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const { db, initializeDatabase, supabase } = require("./database");

function passwordHash(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function loadSeedRooms() {
  const seedDatabase = new Database(":memory:");
  try {
    seedDatabase.exec(`
      CREATE TABLE rooms (
        name TEXT PRIMARY KEY,
        capacity INTEGER NOT NULL,
        equipment TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT ''
      )
    `);
    seedDatabase.exec(fs.readFileSync(path.join(__dirname, "..", "database", "seed.sql"), "utf8"));
    return seedDatabase.prepare(
      "SELECT name,capacity,equipment,description FROM rooms ORDER BY rowid"
    ).all();
  } finally {
    seedDatabase.close();
  }
}

async function ensureSeedRooms() {
  const seedRooms = loadSeedRooms();
  const lectureTheatre = seedRooms.find(room => room.name === "TU201");
  if (db.isSupabase) {
    const { error: updateError } = await supabase.from("rooms")
      .update({
        capacity: lectureTheatre.capacity,
        equipment: lectureTheatre.equipment,
        description: lectureTheatre.description
      })
      .eq("name", "TU201")
      .eq("capacity", 6)
      .eq("equipment", "Monitor, Whiteboard");
    if (updateError) throw new Error(`Supabase room update failed: ${updateError.message}`);

    const { data: existingRooms, error: selectError } = await supabase.from("rooms").select("name");
    if (selectError) throw new Error(`Supabase room check failed: ${selectError.message}`);
    const existingNames = new Set(existingRooms.map(room => room.name));
    const missingRooms = seedRooms.filter(room => !existingNames.has(room.name));
    for (let offset = 0; offset < missingRooms.length; offset += 500) {
      const { error } = await supabase.from("rooms").insert(missingRooms.slice(offset, offset + 500));
      if (error) throw new Error(`Supabase room seeding failed: ${error.message}`);
    }
    return;
  }

  await db.run(`
    UPDATE rooms SET capacity=?,equipment=?,description=?
    WHERE name=? AND capacity=6 AND equipment='Monitor, Whiteboard'`,
  [
    lectureTheatre.capacity, lectureTheatre.equipment,
    lectureTheatre.description, lectureTheatre.name
  ]);
  for (const room of seedRooms) {
    const existing = await db.get("SELECT id FROM rooms WHERE name=?", [room.name]);
    if (!existing) {
      await db.run(
        "INSERT INTO rooms (name,capacity,equipment,description) VALUES (?,?,?,?)",
        [room.name, room.capacity, room.equipment, room.description]
      );
    }
  }
}

async function seed() {
  const adminPassword = process.env.INITIAL_ADMIN_PASSWORD || "admin123";
  const studentPassword = process.env.INITIAL_STUDENT_PASSWORD || "student123";
  if (process.env.NODE_ENV === "production" &&
      (!process.env.INITIAL_ADMIN_PASSWORD || !process.env.INITIAL_STUDENT_PASSWORD)) {
    throw new Error("Set INITIAL_ADMIN_PASSWORD and INITIAL_STUDENT_PASSWORD before starting in production.");
  }

  await initializeDatabase();
  if (db.isSupabase) {
    const { count, error: countError } = await supabase.from("users").select("id", { count: "exact", head: true });
    if (countError) throw new Error(`Supabase seed check failed: ${countError.message}`);
    await ensureSeedRooms();
    if (count > 0) {
      console.log("Database already contains data; seed skipped.");
      return;
    }

    const users = await supabase.from("users").insert([
      { name: "Student User", email: "student@connect.polyu.hk", password_hash: passwordHash(studentPassword), role: "student" },
      { name: "Alex Chan", email: "alex.chan@polyu.edu.hk", password_hash: passwordHash(studentPassword), role: "student" },
      { name: "Room Administrator", email: "admin@polyu.edu.hk", password_hash: passwordHash(adminPassword), role: "admin" }
    ]).select("id,email");
    if (users.error) throw new Error(`Supabase user seeding failed: ${users.error.message}`);

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const date = tomorrow.toISOString().slice(0, 10);
    const student = users.data.find(user => user.email === "student@connect.polyu.hk");
    const rooms = await supabase.from("rooms").select("id,name").in("name", ["PQ301", "TU201"]);
    if (rooms.error) throw new Error(`Supabase room lookup failed: ${rooms.error.message}`);
    const pq301 = rooms.data.find(room => room.name === "PQ301");
    const tu201 = rooms.data.find(room => room.name === "TU201");
    const reservations = await supabase.from("reservations").insert([
      { user_id: student.id, room_id: pq301.id, date, start_time: "10:00", end_time: "12:00", purpose: "COMP3421 project meeting", attendees: 5, status: "confirmed" },
      { user_id: student.id, room_id: tu201.id, date, start_time: "14:00", end_time: "16:00", purpose: "Interview practice", attendees: 4, status: "confirmed" }
    ]);
    if (reservations.error) throw new Error(`Supabase reservation seeding failed: ${reservations.error.message}`);
    console.log("Seed data created.");
    return;
  }

  const seedVersion = await db.get("SELECT COUNT(*) AS count FROM users");
  await ensureSeedRooms();
  if (Number(seedVersion.count) > 0) {
    console.log("Database already contains data; seed skipped.");
    return;
  }

  await db.transaction(async tx => {
    await tx.run(
      "INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)",
      ["Student User", "student@connect.polyu.hk", passwordHash(studentPassword), "student"]
    );
    await tx.run(
      "INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)",
      ["Alex Chan", "alex.chan@polyu.edu.hk", passwordHash(studentPassword), "student"]
    );
    await tx.run(
      "INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)",
      ["Room Administrator", "admin@polyu.edu.hk", passwordHash(adminPassword), "admin"]
    );

    const student = await tx.get("SELECT id FROM users WHERE email=?", ["student@connect.polyu.hk"]);
    const pq301 = await tx.get("SELECT id FROM rooms WHERE name=?", ["PQ301"]);
    const tu201 = await tx.get("SELECT id FROM rooms WHERE name=?", ["TU201"]);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const date = tomorrow.toISOString().slice(0, 10);
    await tx.run(
      "INSERT INTO reservations (user_id,room_id,date,start_time,end_time,purpose,attendees,status) VALUES (?,?,?,?,?,?,?,?)",
      [student.id, pq301.id, date, "10:00", "12:00", "COMP3421 project meeting", 5, "confirmed"]
    );
    await tx.run(
      "INSERT INTO reservations (user_id,room_id,date,start_time,end_time,purpose,attendees,status) VALUES (?,?,?,?,?,?,?,?)",
      [student.id, tu201.id, date, "14:00", "16:00", "Interview practice", 4, "confirmed"]
    );
  });
  console.log("Seed data created.");
}

if (require.main === module) {
  seed()
    .catch(error => {
      console.error("Database seeding failed:", error);
      process.exitCode = 1;
    })
    .finally(() => db.close());
}

module.exports = seed;
module.exports.ensureSeedRooms = ensureSeedRooms;

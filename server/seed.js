const crypto = require("crypto");
const { db, initializeDatabase, supabase } = require("./database");

function passwordHash(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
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

    const rooms = await supabase.from("rooms").insert([
      { name: "PQ301", building: "Pao Yue-kong Library", floor: "3/F", capacity: 8, equipment: "Projector, Whiteboard", description: "Quiet group study room" },
      { name: "PQ305", building: "Pao Yue-kong Library", floor: "3/F", capacity: 12, equipment: "Display, HDMI, Whiteboard", description: "Collaborative study room" },
      { name: "PQ406", building: "Pao Yue-kong Library", floor: "4/F", capacity: 20, equipment: "Projector, Microphone", description: "Presentation practice room" },
      { name: "TU201", building: "TU Building", floor: "2/F", capacity: 6, equipment: "Monitor, Whiteboard", description: "Small seminar room" },
      { name: "TU207", building: "TU Building", floor: "2/F", capacity: 16, equipment: "Projector, Audio, Camera", description: "Team project room" },
      { name: "M1501", building: "M Building", floor: "15/F", capacity: 30, equipment: "Projector, Microphone, Video conferencing", description: "Large meeting room" }
    ]).select("id,name");
    if (rooms.error) throw new Error(`Supabase room seeding failed: ${rooms.error.message}`);

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const date = tomorrow.toISOString().slice(0, 10);
    const student = users.data.find(user => user.email === "student@connect.polyu.hk");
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
  if (Number(seedVersion.count) > 0) {
    console.log("Database already contains data; seed skipped.");
    return;
  }

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const date = tomorrow.toISOString().slice(0, 10);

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

    const rooms = [
      ["PQ301", "Pao Yue-kong Library", "3/F", 8, "Projector, Whiteboard", "Quiet group study room"],
      ["PQ305", "Pao Yue-kong Library", "3/F", 12, "Display, HDMI, Whiteboard", "Collaborative study room"],
      ["PQ406", "Pao Yue-kong Library", "4/F", 20, "Projector, Microphone", "Presentation practice room"],
      ["TU201", "TU Building", "2/F", 6, "Monitor, Whiteboard", "Small seminar room"],
      ["TU207", "TU Building", "2/F", 16, "Projector, Audio, Camera", "Team project room"],
      ["M1501", "M Building", "15/F", 30, "Projector, Microphone, Video conferencing", "Large meeting room"]
    ];
    for (const room of rooms) {
      await tx.run(
        "INSERT INTO rooms (name,building,floor,capacity,equipment,description) VALUES (?,?,?,?,?,?)",
        room
      );
    }

    await tx.run(
      "INSERT INTO reservations (user_id,room_id,date,start_time,end_time,purpose,attendees,status) VALUES (?,?,?,?,?,?,?,?)",
      [1, 1, date, "10:00", "12:00", "COMP3421 project meeting", 5, "confirmed"]
    );
    await tx.run(
      "INSERT INTO reservations (user_id,room_id,date,start_time,end_time,purpose,attendees,status) VALUES (?,?,?,?,?,?,?,?)",
      [1, 4, date, "14:00", "16:00", "Interview practice", 4, "confirmed"]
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

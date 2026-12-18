const crypto = require("crypto");
const { db, initializeDatabase, supabase } = require("./database");

function passwordHash(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

const REAL_ROOMS = [
  {
    name: "AG206",
    building: "AG",
    floor: "2/F",
    capacity: 100,
    equipment: "1 Projector, Ceiling Mic, 2 Wireless Handheld Mics, Ceiling PTZ Camera, AirMedia, Integrated Touch Pad",
    description: "GT room with flexible furniture, multiple wireless mics, and wireless screen sharing"
  },
  {
    name: "BC203",
    building: "BC",
    floor: "2/F",
    capacity: 90,
    equipment: "2 Projectors, Ceiling Mic, 2 Wireless Handheld Mics, Ceiling PTZ Camera, AirMedia, Integrated Touch Pad",
    description: "GT room with flexible furniture, multiple wireless mics, and wireless screen sharing"
  },
  {
    name: "DE301",
    building: "DE",
    floor: "3/F",
    capacity: 40,
    equipment: "Smart Panel, Wireless Handheld Mic, Wireless Body Pack, IdeaShare App",
    description: "GT room with Smart Panel and wireless screen sharing; no ceiling camera"
  },
  {
    name: "TU103",
    building: "TU Building",
    floor: "1/F",
    capacity: 131,
    equipment: "2 Projectors, 3 LCD Displays, Wireless Handheld Mic, Wireless Body Pack, Ceiling PTZ Camera, Integrated Touch Pad",
    description: "Lecture Theatre"
  },
  {
    name: "TU201",
    building: "TU Building",
    floor: "2/F",
    capacity: 204,
    equipment: "3 Projectors, 6 LCD Displays, Wireless Handheld Mic, Wireless Body Pack, Ceiling PTZ Camera, Integrated Touch Pad",
    description: "Lecture Theatre"
  },
  {
    name: "V322",
    building: "V",
    floor: "3/F",
    capacity: 300,
    equipment: "32:9 LED Wall, Wireless Handheld Mic, Wireless Body Pack, Ceiling PTZ Camera, AirMedia, Integrated Touch Pad",
    description: "Lecture Theatre"
  },
  {
    name: "Z209",
    building: "Z",
    floor: "2/F",
    capacity: 493,
    equipment: "3 Projectors, Wireless Handheld Mic, Wireless Body Pack, Ceiling PTZ Camera, Integrated Touch Pad",
    description: "Lecture Theatre"
  }
];

async function ensureRealRooms() {
  const lectureTheatre = REAL_ROOMS.find(room => room.name === "TU201");
  if (db.isSupabase) {
    const { error: updateError } = await supabase.from("rooms")
      .update(lectureTheatre)
      .eq("name", "TU201")
      .eq("capacity", 6)
      .eq("equipment", "Monitor, Whiteboard");
    if (updateError) throw new Error(`Supabase room update failed: ${updateError.message}`);

    const { data: existingRooms, error: selectError } = await supabase.from("rooms").select("name");
    if (selectError) throw new Error(`Supabase room check failed: ${selectError.message}`);
    const existingNames = new Set(existingRooms.map(room => room.name));
    const missingRooms = REAL_ROOMS.filter(room => !existingNames.has(room.name));
    if (missingRooms.length) {
      const { error } = await supabase.from("rooms").insert(missingRooms);
      if (error) throw new Error(`Supabase room seeding failed: ${error.message}`);
    }
    return;
  }

  await db.run(`
    UPDATE rooms SET building=?,floor=?,capacity=?,equipment=?,description=?
    WHERE name=? AND capacity=6 AND equipment='Monitor, Whiteboard'`,
  [
    lectureTheatre.building, lectureTheatre.floor, lectureTheatre.capacity,
    lectureTheatre.equipment, lectureTheatre.description, lectureTheatre.name
  ]);
  for (const room of REAL_ROOMS) {
    const existing = await db.get("SELECT id FROM rooms WHERE name=?", [room.name]);
    if (!existing) {
      await db.run(
        "INSERT INTO rooms (name,building,floor,capacity,equipment,description) VALUES (?,?,?,?,?,?)",
        [room.name, room.building, room.floor, room.capacity, room.equipment, room.description]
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
      { name: "TU201", building: "TU Building", floor: "2/F", capacity: 204, equipment: "3 Projectors, 6 LCD Displays, Wireless Handheld Mic, Wireless Body Pack, Ceiling PTZ Camera, Integrated Touch Pad", description: "Lecture Theatre" },
      { name: "TU207", building: "TU Building", floor: "2/F", capacity: 16, equipment: "Projector, Audio, Camera", description: "Team project room" },
      { name: "M1501", building: "M Building", floor: "15/F", capacity: 30, equipment: "Projector, Microphone, Video conferencing", description: "Large meeting room" }
    ]).select("id,name");
    if (rooms.error) throw new Error(`Supabase room seeding failed: ${rooms.error.message}`);
    await ensureRealRooms();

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
      ["TU201", "TU Building", "2/F", 204, "3 Projectors, 6 LCD Displays, Wireless Handheld Mic, Wireless Body Pack, Ceiling PTZ Camera, Integrated Touch Pad", "Lecture Theatre"],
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
  await ensureRealRooms();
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
module.exports.ensureRealRooms = ensureRealRooms;

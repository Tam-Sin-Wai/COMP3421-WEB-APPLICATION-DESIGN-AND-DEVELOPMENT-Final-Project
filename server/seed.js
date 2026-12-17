const crypto = require("crypto");
const { db, initializeDatabase } = require("./database");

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

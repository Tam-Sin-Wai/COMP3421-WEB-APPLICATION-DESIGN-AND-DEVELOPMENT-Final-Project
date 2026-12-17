const fs = require("fs");
const path = require("path");

const source = path.join(__dirname, "..", "client");
const destination = path.join(__dirname, "..", "public");

fs.cpSync(source, destination, { recursive: true });
console.log("Prepared Vercel static assets.");

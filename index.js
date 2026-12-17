const express = require("express");
const { app } = require("./server/server");

const vercelApp = express();
vercelApp.use(app);

module.exports = vercelApp;

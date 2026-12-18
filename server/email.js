const nodemailer = require("nodemailer");

function getSmtpConfiguration() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER || "";
  const password = process.env.SMTP_PASSWORD || "";
  const secureSetting = process.env.SMTP_SECURE;

  if (!host) {
    const error = new Error("SMTP email delivery is not configured.");
    error.code = "SMTP_NOT_CONFIGURED";
    throw error;
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SMTP_PORT must be a valid port number.");
  }
  if (Boolean(user) !== Boolean(password)) {
    throw new Error("Set both SMTP_USER and SMTP_PASSWORD, or leave both empty.");
  }
  if (secureSetting && !["true", "false"].includes(secureSetting.toLowerCase())) {
    throw new Error("SMTP_SECURE must be true or false.");
  }

  const from = process.env.SMTP_FROM || user;
  if (!from) {
    const error = new Error("Set SMTP_FROM to the sender address used for booking emails.");
    error.code = "SMTP_NOT_CONFIGURED";
    throw error;
  }

  const secure = secureSetting ? secureSetting.toLowerCase() === "true" : port === 465;
  return {
    from,
    transport: {
      host,
      port,
      secure,
      requireTLS: Boolean(user) && !secure,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      ...(user ? { auth: { user, pass: password } } : {})
    }
  };
}

async function sendBookingConfirmation({ to, name, roomName, date, startTime, endTime, attendees, purpose }) {
  const configuration = getSmtpConfiguration();
  const transporter = nodemailer.createTransport(configuration.transport);
  await transporter.sendMail({
    from: configuration.from,
    to,
    subject: "Room booking confirmation",
    text: [
      `Hello ${name},`,
      "",
      "Your room booking is confirmed.",
      `Room: ${roomName}`,
      `Date: ${date}`,
      `Time: ${startTime}-${endTime}`,
      `Attendees: ${attendees}`,
      `Purpose: ${purpose}`,
      "",
      "Please keep this email as confirmation of your reservation."
    ].join("\n")
  });
}

module.exports = { sendBookingConfirmation };

const OPENING_MINUTE = 8 * 60 + 30;
const CLOSING_MINUTE = 22 * 60 + 30;
const SLOT_MINUTES = 60;

function getHongKongDateTime(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(now).map(part => [part.type, part.value]));

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minuteOfDay: Number(parts.hour) * 60 + Number(parts.minute),
    second: Number(parts.second)
  };
}

function addDays(date, amount) {
  const next = new Date(`${date}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + amount);
  return next.toISOString().slice(0, 10);
}

function minuteToTime(minute) {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

function isBookableStartInFuture(date, startTime, now = new Date()) {
  const current = getHongKongDateTime(now);
  if (date > current.date) return true;
  if (date < current.date) return false;
  const [hour, minute] = startTime.split(":").map(Number);
  const startMinute = hour * 60 + minute;
  return startMinute > current.minuteOfDay ||
    (startMinute === current.minuteOfDay && current.second === 0);
}

function findNextBookableSlots(rooms, reservations, now = new Date()) {
  const current = getHongKongDateTime(now);
  let candidateDate = current.date;
  let candidateStart = Math.max(
    OPENING_MINUTE,
    OPENING_MINUTE +
      Math.max(0, Math.ceil(
        (current.minuteOfDay + current.second / 60 - OPENING_MINUTE) / SLOT_MINUTES
      )) * SLOT_MINUTES
  );
  if (candidateStart + SLOT_MINUTES > CLOSING_MINUTE) {
    candidateDate = addDays(candidateDate, 1);
    candidateStart = OPENING_MINUTE;
  }

  const bookingsByRoom = new Map();
  for (const reservation of reservations) {
    if (reservation.date < current.date) continue;
    const roomId = String(reservation.room_id);
    if (!bookingsByRoom.has(roomId)) bookingsByRoom.set(roomId, new Map());
    const roomDates = bookingsByRoom.get(roomId);
    if (!roomDates.has(reservation.date)) roomDates.set(reservation.date, []);
    roomDates.get(reservation.date).push(reservation);
  }

  return rooms.map(room => {
    let date = candidateDate;
    let firstStart = candidateStart;
    const roomDates = bookingsByRoom.get(String(room.id)) || new Map();
    const bookedDates = [...roomDates.keys()].filter(value => value >= date).sort();

    for (const bookedDate of bookedDates) {
      if (bookedDate > date) break;
      const bookings = roomDates.get(bookedDate);
      for (let start = firstStart; start + SLOT_MINUTES <= CLOSING_MINUTE; start += SLOT_MINUTES) {
        const end = start + SLOT_MINUTES;
        const overlaps = bookings.some(item =>
          item.start_time < minuteToTime(end) && item.end_time > minuteToTime(start)
        );
        if (!overlaps) {
          return {
            ...room,
            next_bookable: {
              date,
              start_time: minuteToTime(start),
              end_time: minuteToTime(end)
            }
          };
        }
      }
      date = addDays(bookedDate, 1);
      firstStart = OPENING_MINUTE;
    }

    return {
      ...room,
      next_bookable: {
        date,
        start_time: minuteToTime(firstStart),
        end_time: minuteToTime(firstStart + SLOT_MINUTES)
      }
    };
  });
}

module.exports = {
  CLOSING_MINUTE,
  OPENING_MINUTE,
  SLOT_MINUTES,
  findNextBookableSlots,
  getHongKongDateTime,
  isBookableStartInFuture
};

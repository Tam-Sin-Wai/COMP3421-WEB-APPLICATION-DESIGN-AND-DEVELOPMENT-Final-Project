CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student','admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rooms (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  equipment TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  active SMALLINT NOT NULL DEFAULT 1 CHECK (active IN (0,1))
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reservations (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id BIGINT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  purpose TEXT NOT NULL,
  attendees INTEGER NOT NULL CHECK (attendees > 0),
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('confirmed','cancelled','completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS mail_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reservation_id BIGINT REFERENCES reservations(id) ON DELETE SET NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_reservations_room_date
  ON reservations(room_id, date, start_time, end_time);

CREATE OR REPLACE FUNCTION create_room_reservation(
  p_user_id BIGINT,
  p_room_id BIGINT,
  p_date TEXT,
  p_start_time TEXT,
  p_end_time TEXT,
  p_purpose TEXT,
  p_attendees INTEGER
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_room rooms%ROWTYPE;
  reservation_id BIGINT;
BEGIN
  IF p_start_time::TIME < TIME '08:30'
    OR p_end_time::TIME > TIME '22:30'
    OR p_end_time::TIME <= p_start_time::TIME THEN
    RETURN jsonb_build_object('error', 'outside_booking_hours');
  END IF;

  SELECT * INTO selected_room
  FROM public.rooms
  WHERE id = p_room_id AND active = 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'room_not_found');
  END IF;
  IF p_attendees > selected_room.capacity THEN
    RETURN jsonb_build_object('error', 'capacity_exceeded', 'capacity', selected_room.capacity);
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.reservations
    WHERE room_id = p_room_id AND date = p_date AND status = 'confirmed'
      AND start_time < p_end_time AND end_time > p_start_time
  ) THEN
    RETURN jsonb_build_object('error', 'booking_conflict');
  END IF;

  INSERT INTO public.reservations
    (user_id, room_id, date, start_time, end_time, purpose, attendees, status)
  VALUES
    (p_user_id, p_room_id, p_date, p_start_time, p_end_time, p_purpose, p_attendees, 'confirmed')
  RETURNING id INTO reservation_id;

  INSERT INTO public.mail_logs (user_id, reservation_id, to_email, subject, body, status)
  SELECT p_user_id, reservation_id, u.email,
    'Room booking confirmed - ' || selected_room.name,
    selected_room.name || ', ' || p_date || ', ' ||
      p_start_time || '-' || p_end_time || '. Purpose: ' || p_purpose,
    'queued'
  FROM public.users u
  WHERE u.id = p_user_id;

  RETURN jsonb_build_object('reservation_id', reservation_id);
END;
$$;

CREATE OR REPLACE FUNCTION update_room_reservation(
  p_reservation_id BIGINT,
  p_room_id BIGINT,
  p_date TEXT,
  p_start_time TEXT,
  p_end_time TEXT,
  p_purpose TEXT,
  p_attendees INTEGER
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_start_time::TIME < TIME '08:30'
    OR p_end_time::TIME > TIME '22:30'
    OR p_end_time::TIME <= p_start_time::TIME THEN
    RETURN FALSE;
  END IF;

  PERFORM 1 FROM public.rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND OR EXISTS (
    SELECT 1 FROM public.reservations
    WHERE room_id = p_room_id AND date = p_date AND status = 'confirmed'
      AND start_time < p_end_time AND end_time > p_start_time
      AND id <> p_reservation_id
  ) THEN
    RETURN FALSE;
  END IF;

  UPDATE public.reservations
  SET date = p_date, start_time = p_start_time, end_time = p_end_time,
      purpose = p_purpose, attendees = p_attendees
  WHERE id = p_reservation_id;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION create_room_reservation(BIGINT, BIGINT, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION update_room_reservation(BIGINT, BIGINT, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION create_room_reservation(BIGINT, BIGINT, TEXT, TEXT, TEXT, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION update_room_reservation(BIGINT, BIGINT, TEXT, TEXT, TEXT, TEXT, INTEGER) TO service_role;

GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Run npm run seed to create password hashes correctly.
-- This file lists the seed rooms and can be used as a SQL reference.

INSERT OR IGNORE INTO rooms (name, building, floor, capacity, equipment, description)
VALUES
  ('PQ301', 'Pao Yue-kong Library', '3/F', 8, 'Projector, Whiteboard', 'Quiet group study room'),
  ('PQ305', 'Pao Yue-kong Library', '3/F', 12, 'Display, HDMI, Whiteboard', 'Collaborative study room'),
  ('PQ406', 'Pao Yue-kong Library', '4/F', 20, 'Projector, Microphone', 'Presentation practice room'),
  ('TU201', 'TU Building', '2/F', 6, 'Monitor, Whiteboard', 'Small seminar room'),
  ('TU207', 'TU Building', '2/F', 16, 'Projector, Audio, Camera', 'Team project room'),
  ('M1501', 'M Building', '15/F', 30, 'Projector, Microphone, Video conferencing', 'Large meeting room');
